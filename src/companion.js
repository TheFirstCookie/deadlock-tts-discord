import { WebSocket } from 'ws';
import { lookup, Resolver } from 'node:dns';
import { setTimeout as delay } from 'node:timers/promises';
import { findDeadlockLog } from './config.js';
import { followLog, parseChatLine } from './chat.js';
import { Speech } from './speech.js';

const url = new URL(process.env.BRIDGE_URL ?? '');
const secret = process.env.BRIDGE_SECRET?.trim();
if (url.protocol !== 'wss:' && !(url.protocol === 'ws:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('BRIDGE_URL must use secure wss:// for remote servers.');
if (!secret || secret.length < 32) throw new Error('Set BRIDGE_SECRET in .env.');
const log = findDeadlockLog();
const speech = new Speech();
const abort = new AbortController();
let socket;
let state = 'starting';

// New Fly hostnames can be negatively cached by the local DNS resolver. Use a
// public resolver only for Fly's public DNS name if the normal lookup fails.
const publicDns = new Resolver({ timeout: 2000, tries: 2 });
publicDns.setServers(['1.1.1.1', '8.8.8.8']);
function bridgeLookup(hostname, options, callback) {
  lookup(hostname, options, (error, address, family) => {
    if (!error || !hostname.endsWith('.fly.dev')) { callback(error, address, family); return; }
    const targetFamily = options.family === 6 ? 6 : 4;
    const resolve = targetFamily === 6 ? publicDns.resolve6.bind(publicDns) : publicDns.resolve4.bind(publicDns);
    resolve(hostname, (fallbackError, addresses) => {
      if (fallbackError || !addresses.length) { callback(fallbackError ?? error); return; }
      if (options.all) callback(null, addresses.map(address => ({ address, family: targetFamily })));
      else callback(null, addresses[0], targetFamily);
    });
  });
}

function send(data, target = socket) {
  if (target?.readyState === WebSocket.OPEN) target.send(JSON.stringify(data));
}

function shutdown() { abort.abort(); socket?.terminate(); speech.close(); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  await speech.ready();
  console.log(`Companion watching ${log}`);
  followLog(log, line => {
    const chat = parseChatLine(line);
    if (chat) send({ type: 'chat', ...chat });
  }, { signal: abort.signal, onState: next => { state = next; console.log(`Log: ${state}`); send({ type: 'state', state }); } }).catch(error => { console.error(error.message); process.exitCode = 1; shutdown(); });

  while (!abort.signal.aborted) {
    const connection = new WebSocket(url, { headers: { Authorization: `Bearer ${secret}` }, handshakeTimeout: 10000, lookup: bridgeLookup });
    socket = connection;
    await new Promise(resolve => {
      connection.on('open', () => {
        console.log('Connected to hosted bot.');
        send({ type: 'voices', voices: speech.voices }, connection);
        send({ type: 'state', state }, connection);
      });
      connection.on('error', error => console.warn(`Bridge: ${error.message}`));
      connection.on('close', resolve);
      connection.on('message', async raw => {
        let request;
        try { request = JSON.parse(raw.toString()); } catch { return; }
        if (request?.type !== 'speak' || typeof request.text !== 'string' || !Number.isSafeInteger(request.id)) return;
        try {
          const audio = await speech.synthesize(request.text.slice(0, 400), request.options);
          send({ type: 'audio', id: request.id, audio: audio.toString('base64') }, connection);
        } catch (error) { send({ type: 'audio', id: request.id, error: error.message }, connection); }
      });
    });
    if (!abort.signal.aborted) {
      console.log('Bridge disconnected; retrying in five seconds.');
      try { await delay(5000, undefined, { signal: abort.signal }); } catch (error) { if (error.name !== 'AbortError') throw error; }
    }
  }
} catch (error) { console.error(`Companion failed: ${error.message}`); process.exitCode = 1; }
finally { shutdown(); }
