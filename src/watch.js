import { findDeadlockLog } from './config.js';
import { followLog, parseChatLine } from './chat.js';

const file = findDeadlockLog();
const abort = new AbortController();
process.on('SIGINT', () => abort.abort());
console.log(`Watching ${file}`);
await followLog(file, line => {
  const chat = parseChatLine(line);
  if (chat) console.log(`${chat.sender}: ${chat.message}`);
  else if (line.includes('[DLCHATLOG]')) console.log(line);
}, { signal: abort.signal, onState: state => console.log(`Log: ${state}`) });
