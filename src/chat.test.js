import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { followLog, parseChatLine } from './chat.js';

test('parses tagged messages while ignoring startup and unrelated lines', () => {
  assert.deepEqual(parseChatLine('[Panorama] [DLCHATLOG] Игрок|||привет ¦ world'), { sender: 'Игрок', message: 'привет ¦ world' });
  assert.equal(parseChatLine('[DLCHATLOG] chatlogger.js loaded'), null);
  assert.equal(parseChatLine('Random console line: message'), null);
  assert.equal(parseChatLine('[DLCHATLOG] Player|||   '), null);
});

test('tails new complete UTF-8 lines, skips history, and follows replacement logs', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'deadlock-tts-test-'));
  const file = path.join(directory, 'console.log');
  const oldFile = path.join(directory, 'console.old');
  const abort = new AbortController();
  const lines = [];
  await writeFile(file, 'old message\n');
  let markReady;
  const ready = new Promise(resolve => { markReady = resolve; });
  const reader = followLog(file, line => lines.push(line), { signal: abort.signal, interval: 10, onState: state => { if (state === 'following') markReady(); } });
  async function waitFor(count) {
    for (let attempt = 0; attempt < 100 && lines.length < count; attempt++) await delay(10);
    assert.equal(lines.length, count);
  }
  try {
    await ready;
    const message = Buffer.from('[DLCHATLOG] Seven|||привет\r\n');
    const split = message.indexOf(Buffer.from('п')) + 1;
    await appendFile(file, message.subarray(0, split));
    await delay(30);
    assert.deepEqual(lines, []);
    await appendFile(file, message.subarray(split));
    await waitFor(1);
    await rename(file, oldFile);
    await writeFile(file, '[DLCHATLOG] Ivy|||hello\n');
    await waitFor(2);
    assert.deepEqual(lines, ['[DLCHATLOG] Seven|||привет', '[DLCHATLOG] Ivy|||hello']);
  } finally {
    abort.abort();
    await reader;
    await rm(file, { force: true });
    await rm(oldFile, { force: true });
    await rmdir(directory);
  }
});
