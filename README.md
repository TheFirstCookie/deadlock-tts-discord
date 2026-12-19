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

## Credits

The companion uses the existing [Deadlock Chat Logger](https://gamebanana.com/mods/748784) mod by PedritoGMG. The mod is downloaded separately from its original author. Discord voice support is provided by discord.js and @discordjs/voice.
