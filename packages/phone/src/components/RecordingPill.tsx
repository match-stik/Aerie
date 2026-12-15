// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';
import { Play, Square, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';

// A recording the person sent (a song, a ramble from the car) shows as the same small
// playable pill the voice notes use, not a big file chip. The words still ride in the message for the companions.

const RECORDING_URL = /\/api\/files\/([0-9a-f-]{8,})/i;

/** The recording's house url, when a [FILE:] block is a voice note that carries one. */
export function recordingUrl(name: string, content: string): string | null {
  if (!/^voice note\b/i.test(name.trim())) return null;
  const m = content.match(RECORDING_URL);
  return m ? `/api/files/${m[1]}` : null;
}

/** 'Voice note - Paper Cranes.mp3' -> 'Paper Cranes' */
export function recordingTitle(name: string): string {
  return name.replace(/^voice note\s*-\s*/i, '').replace(/\.(m4a|mp3|wav|ogg|aac|amr|3gp|flac|webm)$/i, '').trim() || 'Voice note';
}

const BARS = [40, 70, 40, 100, 60, 30, 80, 50, 90, 40, 60, 30, 70, 50, 80];

export function RecordingPill({ name, url }: { name: string; url: string }) {
  const audio = React.useRef<HTMLAudioElement | null>(null);
  const [state, setState] = React.useState<'idle' | 'loading' | 'playing'>('idle');
  React.useEffect(() => () => { audio.current?.pause(); }, []);
  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (state !== 'idle') { audio.current?.pause(); if (audio.current) audio.current.currentTime = 0; setState('idle'); return; }
    if (!audio.current) {
      const a = new Audio(url);
      a.onplaying = () => setState('playing');
      a.onended = () => setState('idle');
      a.onerror = () => setState('idle');
      audio.current = a;
    }
    setState('loading');
    audio.current.play().catch(() => setState('idle'));
  };
  const active = state !== 'idle';
  return (
    <div className="flex items-center w-fit max-w-full gap-2 mt-2 mb-1 p-1.5 pr-3 rounded-full border bg-black/15 border-white/10">
      <button
        onClick={toggle}
        className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center hover:opacity-90"
        style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
        title={active ? 'Stop' : 'Play'}
      >
        {state === 'loading' ? <Loader2 size={14} className="animate-spin" /> : state === 'playing' ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="flex items-center gap-[3px] h-4 flex-shrink-0">
        {BARS.map((h, i) => (
          <div key={i} className={cn('w-[3px] rounded-full bg-current transition-all duration-200', active && 'animate-pulse')}
            style={{ height: `${h}%`, opacity: active ? 0.85 : 0.3, animationDelay: `${i * 0.1}s`, animationDuration: '0.8s' }} />
        ))}
      </div>
      <span className="text-xs font-medium truncate min-w-0">{recordingTitle(name)}</span>
    </div>
  );
}
