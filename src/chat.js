import { open } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as delay } from 'node:timers/promises';

export function parseChatLine(line) {
  const match = line.match(/\[DLCHATLOG\]\s*(.+?)\|\|\|(.+)$/u);
  if (!match) return null;
  const clean = value => value.replace(/\p{Cc}/gu, ' ').trim();
  const sender = clean(match[1]);
  const message = clean(match[2]);
  return sender && message ? { sender, message } : null;
}

// Start at the end of an existing log, then follow new data even across game restarts.
export async function followLog(file, onLine, { signal, interval = 200, onState = () => {} } = {}) {
  let first = true;
  let identity;
  let offset = 0;
  let decoder = new StringDecoder('utf8');
  let pending = '';
  let state;
  const report = next => {
    if (state !== next) { state = next; onState(next); }
  };
  while (!signal?.aborted) {
    let handle;
    try {
      handle = await open(file, 'r');
      const info = await handle.stat();
      const current = `${info.dev}:${info.ino}:${info.birthtimeMs}`;
      if (identity !== current || info.size < offset) {
        offset = first ? info.size : 0;
        identity = current;
        pending = '';
        decoder = new StringDecoder('utf8');
      }
      first = false;
      report('following');
      const buffer = Buffer.alloc(64 * 1024);
      while (offset < info.size && !signal?.aborted) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, info.size - offset), offset);
        if (!bytesRead) break;
        offset += bytesRead;
        const lines = (pending + decoder.write(buffer.subarray(0, bytesRead))).split('\n');
        pending = lines.pop();
        for (const line of lines) onLine(line.replace(/\r$/, ''));
      }
    } catch (error) {
      if (error.code === 'ENOENT') {
        first = false;
        identity = undefined;
        report('waiting for log');
      } else if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
        report(`waiting for access (${error.code})`);
      } else {
        throw error;
      }
    } finally {
      await handle?.close();
    }
    try { await delay(interval, undefined, { signal }); }
    catch (error) { if (error.name !== 'AbortError') throw error; }
  }
}
