import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/tts.ps1', import.meta.url));

export function selectVoice(voices, sender, text) {
  const language = /\p{Script=Cyrillic}/u.test(text) ? 'ru' : 'en';
  const preferred = voices.filter(voice => voice.culture.startsWith(language));
  const choices = preferred.length ? preferred : voices;
  let hash = 0;
  for (const char of sender) hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
  return choices[hash % choices.length]?.name ?? '';
}

export class Speech {
  #child;
  #requests = new Map();
  #id = 0;
  #ready;
  voices = [];

  constructor() {
    this.#child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true });
    const lines = createInterface({ input: this.#child.stdout });
    this.#ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error('Windows TTS did not initialize.')); this.close(); }, 15000);
      const fail = error => { clearTimeout(timer); reject(error); this.#fail(error); };
      this.#child.on('error', fail);
      this.#child.on('exit', code => fail(new Error(`Windows TTS exited (${code}).`)));
      this.#child.stdin.on('error', fail);
      lines.on('line', line => {
        try {
          const response = JSON.parse(line);
          if (response.voices) {
            this.voices = response.voices;
            clearTimeout(timer);
            resolve();
          } else {
            const request = this.#requests.get(response.id);
            if (!request) return;
            this.#requests.delete(response.id);
            clearTimeout(request.timer);
            if (response.error) request.reject(new Error(response.error));
            else request.resolve(Buffer.from(response.audio, 'base64'));
          }
        } catch (error) { fail(error); }
      });
    });
    this.#child.stderr.on('data', data => console.error(`Windows TTS: ${data.toString().trim()}`));
  }

  async ready() { await this.#ready; }

  #fail(error) {
    for (const request of this.#requests.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    this.#requests.clear();
  }

  async synthesize(text, { voice = '', rate = 1, volume = 70 } = {}) {
    await this.ready();
    if (this.#child.exitCode !== null || this.#child.killed) throw new Error('Windows TTS is unavailable. Restart the bot.');
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#requests.delete(id);
        reject(new Error('Windows TTS timed out.'));
        this.close();
      }, 30000);
      this.#requests.set(id, { resolve, reject, timer });
      this.#child.stdin.write(JSON.stringify({ id, text, voice, rate, volume }) + '\n');
    });
  }

  close() { this.#child.kill(); }

  voiceFor(sender, text) {
    return selectVoice(this.voices, sender, text);
  }
}
