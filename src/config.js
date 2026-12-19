import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function findDeadlockLog() {
  if (process.env.DEADLOCK_LOG_PATH) return path.resolve(process.env.DEADLOCK_LOG_PATH);
  const result = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8' });
  const steam = result.match(/SteamPath\s+REG_SZ\s+(.+)/)?.[1].trim();
  if (!steam) throw new Error('Set DEADLOCK_LOG_PATH in .env.');
  const content = readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8');
  const libraries = [steam, ...Array.from(content.matchAll(/"path"\s+"([^"]+)"/g), match => match[1].replaceAll('\\\\', '\\'))];
  for (const library of libraries) {
    const manifest = path.join(library, 'steamapps', 'appmanifest_1422450.acf');
    if (!existsSync(manifest)) continue;
    const name = readFileSync(manifest, 'utf8').match(/"installdir"\s+"([^"]+)"/)?.[1] ?? 'Deadlock';
    return path.join(library, 'steamapps', 'common', name, 'game', 'citadel', 'console.log');
  }
  throw new Error('Deadlock was not found in Steam libraries. Set DEADLOCK_LOG_PATH in .env.');
}

export function getConfig() {
  const token = process.env.DISCORD_TOKEN?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  const ownerId = process.env.DISCORD_OWNER_ID?.trim();
  if (!token) throw new Error('Set DISCORD_TOKEN in .env.');
  for (const [label, value] of [['DISCORD_GUILD_ID', guildId], ['DISCORD_OWNER_ID', ownerId]]) {
    if (!/^\d{17,20}$/.test(value ?? '')) throw new Error(`Set ${label} in .env.`);
  }
  const remote = process.env.BOT_MODE === 'server';
  const secret = process.env.BRIDGE_SECRET?.trim();
  if (remote && (!secret || secret.length < 32)) throw new Error('Set BRIDGE_SECRET to a random secret of at least 32 characters.');
  return { token, guildId, ownerId, remote, secret, port: Number(process.env.PORT ?? 8080), logPath: remote ? undefined : findDeadlockLog(), translateUrl: process.env.LIBRETRANSLATE_URL?.trim(), translateKey: process.env.LIBRETRANSLATE_API_KEY?.trim() };
}
