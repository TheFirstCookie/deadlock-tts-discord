import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { selectVoice } from './speech.js';

// Only the authenticated companion can publish chat or answer synthesis requests.
export class RemoteSpeech {
  #server;
  #wss;
  #socket;
  #pending = new Map();
  #id = 0;
  #heartbeat;
  #ready;
  voices = [];

  constructor({ secret, port, onChat, onState }) {
    this.#server = createServer((request, response) => {
      response.writeHead(request.url === '/health' ? 200 : 404, { 'Content-Type': 'text/plain' });
      response.end(request.url === '/health' ? 'ok' : 'not found');
    });
    this.#wss = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 });
    this.#server.on('upgrade', (request, socket, head) => {
      const expected = Buffer.from(`Bearer ${secret}`);
      const actual = Buffer.from(request.headers.authorization ?? '');
      if (request.url !== '/bridge' || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        return;
      }
      this.#wss.handleUpgrade(request, socket, head, ws => this.#wss.emit('connection', ws));
    });
    this.#wss.on('connection', socket => {
      this.#socket?.close(1000, 'New companion connected');
      this.#rejectPending(new Error('Companion reconnected.'));
      this.#socket = socket;
      this.voices = [];
      socket.alive = true;
      onState('companion connected; waiting for log');
      socket.on('pong', () => { socket.alive = true; });
      socket.on('error', error => console.warn(`Companion connection: ${error.message}`));
      socket.on('close', () => {
        if (this.#socket !== socket) return;
        this.#socket = undefined;
        this.voices = [];
        this.#rejectPending(new Error('Companion disconnected.'));
        onState('companion offline');
      });
      socket.on('message', raw => {
        if (this.#socket !== socket) return;
        let data;
        try { data = JSON.parse(raw.toString()); } catch { return; }
        if (data?.type === 'voices' && Array.isArray(data.voices)) {
          this.voices = data.voices.filter(voice => typeof voice?.name === 'string' && typeof voice.culture === 'string').slice(0, 100);
        } else if (data?.type === 'state' && typeof data.state === 'string') {
          onState(`companion: ${data.state.slice(0, 100)}`);
        } else if (data?.type === 'chat' && typeof data.sender === 'string' && typeof data.message === 'string') {
          onChat({ sender: data.sender.slice(0, 120), message: data.message.slice(0, 500) });
        } else if (data?.type === 'audio') {
          const request = this.#pending.get(data.id);
          if (!request) return;
          this.#pending.delete(data.id);
          clearTimeout(request.timer);
          if (typeof data.error === 'string') request.reject(new Error(data.error.slice(0, 250)));
          else if (typeof data.audio === 'string') {
            const audio = Buffer.from(data.audio, 'base64');
            if (!audio.length || audio.length > 8 * 1024 * 1024 || audio.length % 4) request.reject(new Error('Invalid PCM from companion.'));
            else request.resolve(audio);
          } else request.reject(new Error('Missing PCM from companion.'));
        }
      });
    });
    this.#heartbeat = setInterval(() => {
      const socket = this.#socket;
      if (!socket) return;
      if (!socket.alive) socket.terminate();
      else { socket.alive = false; socket.ping(); }
    }, 25000);
    this.#ready = new Promise((resolve, reject) => {
      this.#server.once('error', reject);
      this.#server.listen(port, '0.0.0.0', resolve);
    });
  }

  get connected() { return this.#socket?.readyState === WebSocket.OPEN; }

  get port() { return this.#server.address()?.port; }

  async ready() { await this.#ready; }

  voiceFor(sender, text) { return selectVoice(this.voices, sender, text); }

  #rejectPending(error) {
    for (const request of this.#pending.values()) { clearTimeout(request.timer); request.reject(error); }
    this.#pending.clear();
  }

  async synthesize(text, options) {
    if (!this.connected) throw new Error('The gaming PC companion is offline.');
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.#pending.delete(id); reject(new Error('Companion speech timed out.')); }, 30000);
      this.#pending.set(id, { resolve, reject, timer });
      this.#socket.send(JSON.stringify({ type: 'speak', id, text, options }), error => {
        if (!error) return;
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(error);
      });
    });
  }

  close() {
    clearInterval(this.#heartbeat);
    this.#rejectPending(new Error('Bot shutting down.'));
    this.#socket?.terminate();
    this.#wss.close();
    this.#server.close();
  }
}
