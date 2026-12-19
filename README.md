# Deadlock TTS Discord

A Windows companion bot that reads new Deadlock text chat aloud in a Discord voice channel. Once it is running, it watches the game console log, converts tagged chat messages to speech with installed Windows voices, and plays them through Discord. No paid TTS key is required.

## Setup

1. Install Node.js 22.12 or newer, then run `npm install` in this repository.
2. Copy `.env.example` to `.env`. The bot automatically discovers Deadlock through Steam unless `DEADLOCK_LOG_PATH` is set.
3. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application. On its **Bot** tab, reset/copy the token and put it in `DISCORD_TOKEN` in `.env`. Keep this file private.
4. In Discord, enable Developer Mode under User Settings → Advanced. Right-click your server and copy its ID into `DISCORD_GUILD_ID`. Right-click your own account and copy its ID into `DISCORD_OWNER_ID`.
5. In the application's Installation settings, select Guild Install. Use the `bot` and `applications.commands` scopes and View Channel, Send Messages, Connect and Speak permissions. Invite the bot to your server. The bot also prints an invite link at startup. No privileged intents are needed.
6. Install [Deadlock Chat Logger by PedritoGMG](https://gamebanana.com/mods/748784) via Deadlock Mod Manager, or run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/install-chat-logger.ps1` with Deadlock closed. This downloads the original pinned VPK from GameBanana, verifies its checksum and installs it in an unused slot. Valve's official mod policy and compatibility of this community UI mod are unverified. Updates to the game's chat panel may require an updated logger. If you already use a mod that overrides the chat UI, the two may conflict.
7. In Steam, right-click Deadlock → Properties → Launch Options. Add `-condebug -console`, preserving existing launch options. Start Deadlock.
8. Run `npm start`, join a regular Discord voice channel, and enter `/join` in your server. Use `/test` to verify the bot can speak. Enter a match or lobby and send a chat message to test the game bridge. `/leave` disconnects it.

The file watcher starts at the end of an existing log to avoid reading old chat. It checks for new messages every 200 ms. An already running bot follows a newly created log after the game starts. The queue discards stale messages after 15 seconds and caps pending messages so busy chat does not create minutes of speech backlog.

## Commands

| Command | Action |
| --- | --- |
| `/join` | Connect to your current voice channel |
| `/leave` | Disconnect |
| `/pause`, `/resume` | Stop/resume new chat |
| `/skip` | Skip the current message |
| `/test` | Play a test phrase |
| `/status` | Show connection and log status |
| `/volume` | Set volume from 0 to 100 |
| `/speed` | Set speech rate from -10 to 10 |
| `/voice` | Choose an installed Windows voice or `auto` |
| `/ownchat` | Toggle your own in-game messages |
| `/translate` | Toggle optional Cyrillic-to-English translation |

Only the account configured as `DISCORD_OWNER_ID` can control the bot. Settings are in memory and reset when the bot restarts. In auto mode the bot picks a consistent available voice for each player name and prefers a Russian voice for Cyrillic text if one is installed. Run `npm run voices` to list the Windows voices available.

The upstream logger provides sender name and message for both team and all-chat. It does not encode the originating chat channel or hero, so this version reads both channels together and assigns voices by sender name. The logger ignores map pings.

## Translation (optional)

Set `LIBRETRANSLATE_URL` to the base URL of a running LibreTranslate instance (for example `http://localhost:5000`) and set `LIBRETRANSLATE_API_KEY` if required. Restart the bot and enable `/translate enabled:True`. Cyrillic messages are sent to that service for English translation. If the service times out or fails, the original text is spoken. Translation is disabled by default.

## Troubleshooting

- Run `npm run watch`, then send a **new** in-game message. This should print the sender and message. If there is no output, check the logger mod, the launch options and the log path. Restart Deadlock after installing the VPK.
- If the voice bot cannot connect, verify its server and voice-channel permissions. This project uses Discord's DAVE-compatible voice library.
- If `/join` is missing, ensure the bot was installed with application commands and the server ID is correct. Restart the bot to register guild commands again.
- To remove the logger, disable it in Deadlock Mod Manager or remove only the VPK explicitly reported by the installer, with Deadlock closed.

## Hosted bot (Fly.io or another server)

The Discord bot can run on a Linux server around the clock. The Windows companion follows the game log and generates speech on the gaming PC, communicating over an authenticated WebSocket. While the PC is off, the Discord bot remains online and reports that the companion is offline.

1. Generate a random bridge secret, for example `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep it private.
2. Set the Discord token, server ID, owner ID and `BRIDGE_SECRET` as server environment secrets. The Dockerfile sets `BOT_MODE=server` and exposes port 8080. A single Fly Machine is sufficient. Use HTTPS/WSS via the hosting provider's TLS endpoint.
3. For Fly.io, set a unique `app` in `fly.toml`, create the app, stage its secrets, then run `fly deploy --ha=false`. The config keeps one small Machine running. GitHub is optional. Check your plan and expected cost before deploying.
4. On the gaming PC, set `BRIDGE_URL=wss://<your-app>.fly.dev/bridge` and the same `BRIDGE_SECRET` in `.env`, then run `npm run companion` in place of `npm start`.
5. Use `/join` and `/test` in Discord. The server terminates unauthorized bridge connections and the PC companion reconnects automatically if the connection drops.

To run the companion automatically in the background when you sign in to Windows, execute `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/install-companion-startup.ps1` after setting up `.env`. Use Windows Task Scheduler to stop or disable the **Deadlock TTS Companion** task. Its logs are in `.tmp/companion.log` and `.tmp/companion-errors.log`.

### Romanian neural voices (optional)

With Python 3.9 or newer installed, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/install-romanian-voices.ps1` to install a local Piper runtime and two Romanian models. Restart the companion, then select `/voice name:Romanian Liana (Neural)` or `/voice name:Romanian Mihai (Neural)`. Liana is trained to pronounce common English loanwords within Romanian text. The models run on your PC and do not add cloud TTS costs.

For more playful accents, choose `Romanian Goblin` (squeaky male), `Romanian Deep Boss` (deep male), or `Romanian Helium` (high-pitched female) from `/voice`. These presets use the same Romanian models with pitch effects.

The Liana model and its Romanian dictionary are by [eduardem](https://huggingface.co/eduardem/piper-liana-romanian), licensed CC BY-NC 4.0 for non-commercial use. Mihai is from [Piper Voices](https://huggingface.co/rhasspy/piper-voices/tree/main/ro/ro_RO/mihai/medium) and its model card identifies the dataset as CC0. The runtime and downloaded models stay in the ignored `.tmp` directory.

## Credits

The companion uses the existing [Deadlock Chat Logger](https://gamebanana.com/mods/748784) mod by PedritoGMG. The mod is downloaded separately from its original author. Discord voice support is provided by discord.js and @discordjs/voice.
