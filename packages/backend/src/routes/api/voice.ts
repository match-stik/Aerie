// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { Router } from 'express';
import type { VoiceService } from '../../services/voice.js';
import { getFile } from '../../services/files.js';
import { speechAudioFrom, cleanFileTranscript } from '../../services/voice-file.js';
import { transcribeWithAstra } from '../../services/audio-perception.js';
import { getConfigBool } from '../../services/db.js';

const router = Router();

// Voice diagnostics — what's actually loaded into the VoiceService.
// Useful when multi-voice splitting isn't routing the way you'd expect:
// shows the voice IDs mapped per slug, the companions the splitter can see,
// and whether ElevenLabs is reachable at all.
router.get('/voice/status', (req, res) => {
  const voiceService = req.app.locals.voiceService as VoiceService | undefined;
  if (!voiceService) {
    res.status(500).json({ error: 'VoiceService not initialized' });
    return;
  }
  res.json(voiceService.describe());
});

// ElevenLabs credit meter — live subscription usage for the phone's
// Integrations card. The key needs the user_read permission.
router.get('/voice/usage', async (req, res) => {
  const voiceService = req.app.locals.voiceService as VoiceService | undefined;
  if (!voiceService) {
    res.status(500).json({ error: 'VoiceService not initialized' });
    return;
  }
  try {
    res.json(await voiceService.getElevenLabsUsage());
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : 'ElevenLabs usage unavailable',
    });
  }
});

// The ElevenLabs account's voices, for picking a companion's voice by name.
router.get('/voice/voices', async (req, res) => {
  const voiceService = req.app.locals.voiceService as VoiceService | undefined;
  if (!voiceService) {
    res.status(500).json({ error: 'VoiceService not initialized' });
    return;
  }
  try {
    res.json({ voices: await voiceService.listElevenLabsVoices() });
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : 'ElevenLabs voices unavailable',
    });
  }
});

// Claude subscription usage: the newest reading from Claude Code's own /usage
// screen or a lane's status line (services/subscription-usage.ts). No login is
// read. Asking from the open meter starts a fresh /usage read when the last
// one is old (services/claude-usage-screen.ts).
router.get('/usage/claude', async (req, res) => {
  try {
    const { getClaudeUsage, CLAUDE_STATUS_LINE_FILE } = await import('../../services/subscription-usage.js');
    res.json(await getClaudeUsage(CLAUDE_STATUS_LINE_FILE, { refresh: true }));
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : 'Claude usage unavailable',
    });
  }
});

// Codex rate limits — read from the freshest token_count stamp the daemon
// writes into its own session transcripts. No API call, refreshes every sweep.
router.get('/usage/codex', async (req, res) => {
  try {
    const { getCodexUsage } = await import('../../services/subscription-usage.js');
    res.json(await getCodexUsage());
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : 'Codex usage unavailable',
    });
  }
});

// Painter credits — OpenArt credits and Mage gems, each read on its own so one
// failing still shows the other. Cached 60s.
router.get('/usage/images', async (_req, res) => {
  try {
    const { getImageCredits } = await import('../../services/image-credits.js');
    res.json(await getImageCredits());
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : 'Painter credits unavailable',
    });
  }
});

// Wipe cached TTS audio. With no body, clears every cached file —
// useful when the splitter changed and you want existing messages
// re-generated under the new rules. With { messageId }, clears one.
router.post('/voice/clear-tts-cache', async (req, res) => {
  const { clearMessageTts } = await import('../../services/db.js');
  const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId : undefined;
  const removed = clearMessageTts(messageId);
  const { forgetMessageTtsReplay } = await import('./message-tts.js');
  const replaysDropped = forgetMessageTtsReplay(messageId);
  res.json({ success: true, removed, replaysDropped });
});

// Force-reload voice secrets from the DB. The /api/secrets PUT route calls
// refresh() automatically; this is here for the case where a companion was
// added via /api/companions after boot — the splitter caches nothing, but
// orphan voice IDs whose slug only just got registered won't be picked up
// without a re-read.
router.post('/voice/refresh', (req, res) => {
  const voiceService = req.app.locals.voiceService as VoiceService | undefined;
  if (!voiceService) {
    res.status(500).json({ error: 'VoiceService not initialized' });
    return;
  }
  voiceService.refresh();
  res.json({ success: true, ...voiceService.describe() });
});

// A whole recording attached, written out in one go.
// Body { fileId } of something already uploaded to /api/files; answers { text }.
router.post('/voice/transcribe-file', async (req, res) => {
  const voiceService = req.app.locals.voiceService as VoiceService | undefined;
  if (!voiceService) { res.status(500).json({ error: 'Voice is not set up in this house.' }); return; }
  const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId : '';
  const file = fileId ? getFile(fileId) : null;
  if (!file || !file.mimeType.startsWith('audio/')) { res.status(404).json({ error: 'That recording is not in the house.' }); return; }
  try {
    // With assisted listening on, Astra writes it out first (it hears the pauses and the singing);
    // anything short of words falls back to the transcribers.
    if (getConfigBool('voice.assisted_listening', false)) {
      const startedAt = Date.now();
      const astra = await transcribeWithAstra(fileId);
      if (astra) {
        console.log(`[voice] Astra wrote out a recording in ${Date.now() - startedAt}ms (${astra.length} chars)`);
        res.json({ text: astra });
        return;
      }
      console.warn(`[voice] Astra gave no words after ${Date.now() - startedAt}ms; falling back to the transcribers`);
    }
    const { audio, mimeType } = await speechAudioFrom(file.path, file.mimeType);
    const text = cleanFileTranscript(await voiceService.transcribe(audio, mimeType));
    if (!text) console.warn(`[voice] Every transcriber came back without words for a recording (${audio.length} bytes)`);
    res.json({ text });
  } catch (err) {
    console.error('[voice] transcribing a recording failed:', err);
    res.status(502).json({ error: 'The recording could not be written out just now.' });
  }
});

export default router;
