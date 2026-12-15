// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Discord admin routes — settings, pairings, rules management
// These are UI-facing endpoints for Discord configuration.

import { shareWithInternal } from '../internal-server.js';
import { Router } from 'express';
import { setConfig, getConfigBool } from '../services/db.js';
import { getSecret } from '../services/secrets.js';
import { registry } from '../services/ws.js';
import { DiscordService } from '../services/discord/index.js';
import { getDiscordConfig, getAllowedUsers, getAllowedGuilds, getActiveChannels } from '../services/discord/config.js';
import { getRulesData, saveRules } from '../services/discord/rules.js';
import type { ServerRule, ChannelRule, UserRule, RulesData } from '../services/discord/rules.js';
import type { AgentService } from '../services/agent.js';

import { discordLanding, DISCORD_LANDINGS, type DiscordLanding } from '../services/discord/room-thread.js';
import { getConfig as readConfig } from '../services/db.js';

function landingSettings() {
  const own = (readConfig('discord.own_thread_channels') || '').split(',').map((x) => x.trim()).filter(Boolean);
  return { landing: discordLanding(), ownThreadChannels: own };
}

const router = Router();

// GET /discord/status
router.get('/discord/status', (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    const configEnabled = getConfigBool('discord.enabled', false);
    const hasToken = !!getSecret('discord_bot_token');
    if (!discordService) {
      res.json({ enabled: false, configEnabled, hasToken });
      return;
    }
    res.json({ enabled: true, configEnabled, hasToken, ...discordService.getStats() });
  } catch (error) {
    console.error('Error fetching Discord status:', error);
    res.status(500).json({ error: 'Failed to fetch Discord status' });
  }
});

// POST /discord/toggle
router.post('/discord/toggle', async (req, res) => {
  try {
    const { enabled } = req.body as { enabled: boolean };
    const agentService = req.app.locals.agentService as AgentService;

    if (enabled) {
      if (!getSecret('discord_bot_token')) {
        res.status(400).json({ error: 'Discord bot token not set — add it in the Discord app or Settings → Secrets' });
        return;
      }
      if (req.app.locals.discordService) {
        res.json({ success: true, message: 'Already running' });
        return;
      }
      const service = new DiscordService(agentService, registry);
      await service.start();
      req.app.locals.discordService = service;
      shareWithInternal('discordService', service);
      setConfig('discord.enabled', 'true');
      console.log('[Discord] Gateway enabled via settings toggle');
      res.json({ success: true, message: 'Discord gateway started' });
    } else {
      const service = req.app.locals.discordService as DiscordService | null;
      if (service) {
        await service.stop();
        req.app.locals.discordService = null;
        shareWithInternal('discordService', null);
      }
      setConfig('discord.enabled', 'false');
      console.log('[Discord] Gateway disabled via settings toggle');
      res.json({ success: true, message: 'Discord gateway stopped' });
    }
  } catch (error) {
    console.error('Error toggling Discord:', error);
    res.status(500).json({ error: 'Failed to toggle Discord gateway' });
  }
});

// GET /discord/pairings
router.get('/discord/pairings', (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    if (!discordService) {
      res.json({ pending: [], approved: [] });
      return;
    }
    const pairing = discordService.getPairingService();
    res.json({
      pending: pairing.listPending(),
      approved: pairing.listApproved(),
    });
  } catch (error) {
    console.error('Error fetching pairings:', error);
    res.status(500).json({ error: 'Failed to fetch pairings' });
  }
});

// GET /discord/rooms — the servers the bot is in and their text channels, so
// the phone can offer them by name. Empty (not an error) while Discord is off
// or still connecting: the pickers fall back to typing an ID.
router.get('/discord/rooms', (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    res.json({ connected: !!discordService?.isConnected(), servers: discordService ? discordService.listRooms() : [] });
  } catch (error) {
    console.error('Error listing Discord rooms:', error);
    res.status(500).json({ error: 'Failed to list Discord rooms' });
  }
});

// POST /discord/pairings/:code/approve
router.post('/discord/pairings/:code/approve', (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    if (!discordService) {
      res.status(503).json({ error: 'Discord not enabled' });
      return;
    }
    const pairing = discordService.getPairingService();
    const result = pairing.approve(req.params.code, 'user');
    if (result.success) {
      res.json({ success: true, userId: result.userId });
    } else {
      res.status(400).json({ error: result.error });
    }
  } catch (error) {
    console.error('Error approving pairing:', error);
    res.status(500).json({ error: 'Failed to approve pairing' });
  }
});

// DELETE /discord/pairings/:userId
router.delete('/discord/pairings/:userId', (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    if (!discordService) {
      res.status(503).json({ error: 'Discord not enabled' });
      return;
    }
    const pairing = discordService.getPairingService();
    const revoked = pairing.revoke(req.params.userId);
    res.json({ success: revoked });
  } catch (error) {
    console.error('Error revoking pairing:', error);
    res.status(500).json({ error: 'Failed to revoke pairing' });
  }
});

// GET /discord/settings — all config values
// GET /discord/people — names for everyone the house knows by Discord id:
// the allowed people and the people with rules. Empty names while Discord
// is off; the phone then shows the id as before.
router.get('/discord/people', async (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    const ids = new Set<string>([...getAllowedUsers()]);
    try { for (const id of Object.keys(getRulesData().users ?? {})) ids.add(id); } catch { /* no rules yet */ }
    res.json({ people: discordService ? await discordService.namePeople([...ids]) : [...ids].map((id) => ({ id, name: null })) });
  } catch (error) {
    console.error('Error naming Discord people:', error);
    res.status(500).json({ error: 'Failed to name Discord people' });
  }
});

// GET /discord/owner — who the bot belongs to, by name, read from Discord
// (the application's owner), beside the owner the house has on file, and
// anybody else on the old allow-list, so they stay visible and removable.
router.get('/discord/owner', async (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    const ownerId = getDiscordConfig().ownerUserId;
    const app = discordService ? await discordService.appOwner() : null;
    const others = [...getAllowedUsers()].filter((id) => id && id !== ownerId);
    const named = discordService
      ? await discordService.namePeople([...(ownerId ? [ownerId] : []), ...others])
      : [...(ownerId ? [ownerId] : []), ...others].map((id) => ({ id, name: null }));
    const owner = ownerId ? named.find((p) => p.id === ownerId) ?? { id: ownerId, name: null } : null;
    res.json({
      owner,
      appOwner: app,
      matches: !!(owner && app && owner.id === app.id),
      others: named.filter((p) => p.id !== ownerId),
    });
  } catch (error) {
    console.error('Error reading the Discord owner:', error);
    res.status(500).json({ error: 'Failed to read the Discord owner' });
  }
});

// POST /discord/owner/adopt — make the bot application's owner the house's
// owner. The only way to change it from the phone, so it can only ever be
// the person who owns the bot on Discord.
router.post('/discord/owner/adopt', async (req, res) => {
  try {
    const discordService = req.app.locals.discordService as DiscordService | null;
    const app = discordService ? await discordService.appOwner() : null;
    if (!app) { res.status(409).json({ error: "Discord isn't connected, so the bot's owner can't be read." }); return; }
    setConfig('discord.ownerUserId', app.id);
    const rest = [...getAllowedUsers()].filter((id) => id !== app.id);
    setConfig('discord.allowedUsers', [app.id, ...rest].join(','));
    res.json({ owner: app });
  } catch (error) {
    console.error('Error adopting the Discord owner:', error);
    res.status(500).json({ error: 'Failed to set the owner' });
  }
});

router.get('/discord/settings', (req, res) => {
  try {
    const config = getDiscordConfig();
    res.json({
      ...config,
      allowedUsers: [...getAllowedUsers()],
      allowedGuilds: [...getAllowedGuilds()],
      activeChannels: [...getActiveChannels()],
      ...landingSettings(),
    });
  } catch (error) {
    console.error('Error fetching Discord settings:', error);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// PUT /discord/settings — partial update of config values
router.put('/discord/settings', (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;

    const settingsMap: Record<string, string> = {
      ownerUserId: 'discord.ownerUserId',
      requireMentionInGuilds: 'discord.requireMentionInGuilds',
      debounceMs: 'discord.debounceMs',
      pairingExpiryMs: 'discord.pairingExpiryMs',
      ownerActiveThresholdMin: 'discord.ownerActiveThresholdMin',
      deferPollIntervalMs: 'discord.deferPollIntervalMs',
      deferMaxAgeMs: 'discord.deferMaxAgeMs',
      judgeEnabled: 'discord.judgeEnabled',
      judgeBeatMs: 'discord.judgeBeatMs',
      judgeMaxWaitMs: 'discord.judgeMaxWaitMs',
      botLoopCooldownMs: 'discord.botLoopCooldownMs',
    };

    const setSettingsMap: Record<string, string> = {
      allowedUsers: 'discord.allowedUsers',
      allowedGuilds: 'discord.allowedGuilds',
      activeChannels: 'discord.activeChannels',
    };

    let updated = 0;

    for (const [key, dbKey] of Object.entries(settingsMap)) {
      if (key in body) {
        setConfig(dbKey, String(body[key]));
        updated++;
      }
    }

    for (const [key, dbKey] of Object.entries(setSettingsMap)) {
      if (key in body) {
        const val = body[key];
        const str = Array.isArray(val) ? val.join(',') : String(val);
        setConfig(dbKey, str);
        updated++;
      }
    }

    // Where room talk lands (room-thread.ts).
    if ('landing' in body) {
      if (!DISCORD_LANDINGS.includes(body.landing as DiscordLanding)) {
        res.status(400).json({ error: `landing must be one of ${DISCORD_LANDINGS.join(', ')}` });
        return;
      }
      setConfig('discord.landing', String(body.landing));
      updated++;
    }
    if ('ownThreadChannels' in body) {
      const val = body.ownThreadChannels;
      setConfig('discord.own_thread_channels', (Array.isArray(val) ? val.join(',') : String(val ?? '')).trim());
      updated++;
    }

    const config = getDiscordConfig();
    res.json({
      success: true,
      updated,
      ...config,
      allowedUsers: [...getAllowedUsers()],
      allowedGuilds: [...getAllowedGuilds()],
      activeChannels: [...getActiveChannels()],
      ...landingSettings(),
    });
  } catch (error) {
    console.error('Error updating Discord settings:', error);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// GET /discord/rules — full rules blob
router.get('/discord/rules', (req, res) => {
  try {
    res.json(getRulesData());
  } catch (error) {
    console.error('Error fetching Discord rules:', error);
    res.status(500).json({ error: 'Failed to fetch rules' });
  }
});

// PUT /discord/rules — full rules blob replace + reload
router.put('/discord/rules', (req, res) => {
  try {
    const data = req.body as RulesData;
    if (!data.servers || !data.channels || !data.users) {
      res.status(400).json({ error: 'Rules must have servers, channels, and users' });
      return;
    }
    saveRules(data);
    res.json({ success: true, ...getRulesData() });
  } catch (error) {
    console.error('Error saving Discord rules:', error);
    res.status(500).json({ error: 'Failed to save rules' });
  }
});

// POST /discord/rules/server — add/update one server rule
router.post('/discord/rules/server', (req, res) => {
  try {
    const rule = req.body as ServerRule;
    if (!rule.id || !rule.name) {
      res.status(400).json({ error: 'Server rule requires id and name' });
      return;
    }
    const data = getRulesData();
    data.servers[rule.id] = rule;
    saveRules(data);
    res.json({ success: true, rule });
  } catch (error) {
    console.error('Error saving server rule:', error);
    res.status(500).json({ error: 'Failed to save server rule' });
  }
});

// DELETE /discord/rules/server/:id
router.delete('/discord/rules/server/:id', (req, res) => {
  try {
    const data = getRulesData();
    if (!(req.params.id in data.servers)) {
      res.status(404).json({ error: 'Server rule not found' });
      return;
    }
    delete data.servers[req.params.id];
    saveRules(data);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting server rule:', error);
    res.status(500).json({ error: 'Failed to delete server rule' });
  }
});

// POST /discord/rules/channel — add/update one channel rule
router.post('/discord/rules/channel', (req, res) => {
  try {
    const rule = req.body as ChannelRule;
    if (!rule.id || !rule.name) {
      res.status(400).json({ error: 'Channel rule requires id and name' });
      return;
    }
    const data = getRulesData();
    data.channels[rule.id] = rule;
    saveRules(data);
    res.json({ success: true, rule });
  } catch (error) {
    console.error('Error saving channel rule:', error);
    res.status(500).json({ error: 'Failed to save channel rule' });
  }
});

// DELETE /discord/rules/channel/:id
router.delete('/discord/rules/channel/:id', (req, res) => {
  try {
    const data = getRulesData();
    if (!(req.params.id in data.channels)) {
      res.status(404).json({ error: 'Channel rule not found' });
      return;
    }
    delete data.channels[req.params.id];
    saveRules(data);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting channel rule:', error);
    res.status(500).json({ error: 'Failed to delete channel rule' });
  }
});

// POST /discord/rules/user — add/update one user rule
router.post('/discord/rules/user', (req, res) => {
  try {
    const rule = req.body as UserRule;
    if (!rule.id || !rule.name) {
      res.status(400).json({ error: 'User rule requires id and name' });
      return;
    }
    const data = getRulesData();
    data.users[rule.id] = rule;
    saveRules(data);
    res.json({ success: true, rule });
  } catch (error) {
    console.error('Error saving user rule:', error);
    res.status(500).json({ error: 'Failed to save user rule' });
  }
});

// DELETE /discord/rules/user/:id
router.delete('/discord/rules/user/:id', (req, res) => {
  try {
    const data = getRulesData();
    if (!(req.params.id in data.users)) {
      res.status(404).json({ error: 'User rule not found' });
      return;
    }
    delete data.users[req.params.id];
    saveRules(data);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting user rule:', error);
    res.status(500).json({ error: 'Failed to delete user rule' });
  }
});

export default router;
