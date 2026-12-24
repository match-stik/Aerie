// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Notifications switched off in the phone app: the house has to forget that
// phone's token, and only that one.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';

process.env.NODE_ENV = 'test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { loadConfig } = await import('../../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'push-off-')), 'none.yaml'));
const { default: express } = await import('express');
const { initDb, addFcmSubscription, addPushSubscription, listPushSubscriptions } = await import('../../services/db.js');
const { default: push } = await import('./push.js');
initDb(':memory:');

test('off forgets the phone or the browser that asked, and nobody else', async () => {
  addFcmSubscription({ id: 'a', deviceToken: 'phone' });
  addFcmSubscription({ id: 'b', deviceToken: 'tablet' });
  addPushSubscription({ id: 'c', endpoint: 'https://push/c', keysP256dh: 'k', keysAuth: 'a' });
  const app = express();
  app.use(express.json(), push);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const off = (body: unknown) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/push/unsubscribe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    assert.deepEqual(await (await off({ deviceToken: 'phone' })).json(), { success: true, removed: true });
    assert.deepEqual(listPushSubscriptions().map((s) => s.id).sort(), ['b', 'c']);
    assert.equal((await off({ endpoint: 'https://push/c' })).status, 200);
    assert.deepEqual(listPushSubscriptions().map((s) => s.id), ['b']);
    assert.equal((await off({})).status, 400);
  } finally {
    server.close();
  }
});
