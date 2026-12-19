import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { WebSocket } from 'ws';
import { RemoteSpeech } from './bridge.js';

test('authenticates companion and exchanges chat and PCM', async () => {
  const secret = randomBytes(32).toString('hex');
  let receive;
  const chat = new Promise(resolve => { receive = resolve; });
  const bridge = new RemoteSpeech({ secret, port: 0, onChat: receive, onState: () => {} });
  let companion;
  try {
    await bridge.ready();
    const url = `ws://127.0.0.1:${bridge.port}/bridge`;
    const rejected = new WebSocket(url);
    const [error] = await once(rejected, 'error');
    assert.match(error.message, /401/);
    companion = new WebSocket(url, { headers: { Authorization: `Bearer ${secret}` } });
    await once(companion, 'open');
    companion.send(JSON.stringify({ type: 'chat', sender: 'Ivy', message: 'hello' }));
    assert.deepEqual(await chat, { sender: 'Ivy', message: 'hello' });
    const output = Buffer.from([0, 0, 1, 0]);
    companion.on('message', raw => {
      const request = JSON.parse(raw.toString());
      assert.equal(request.text, 'Hello');
      companion.send(JSON.stringify({ type: 'audio', id: request.id, audio: output.toString('base64') }));
    });
    assert.deepEqual(await bridge.synthesize('Hello', {}), output);
  } finally { companion?.terminate(); bridge.close(); }
});
