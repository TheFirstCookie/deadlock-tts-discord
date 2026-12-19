import { ChannelType, Client, Events, GatewayIntentBits, SlashCommandBuilder } from 'discord.js';
import { AudioPlayerStatus, VoiceConnectionStatus, NoSubscriberBehavior, StreamType, createAudioPlayer, createAudioResource, entersState, joinVoiceChannel } from '@discordjs/voice';
import { Readable } from 'node:stream';
import { getConfig } from './config.js';
import { followLog, parseChatLine } from './chat.js';
import { Speech } from './speech.js';
import { RemoteSpeech } from './bridge.js';

const config = getConfig();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Stop } });
const abort = new AbortController();
const queue = [];
const maxQueue = 15;
const settings = { paused: false, volume: 70, rate: 1, voice: 'auto', translate: false, ownChat: true };
let connection;
let generation = 0;
let processing = false;
let logState = 'starting';
const speech = config.remote ? new RemoteSpeech({
  secret: config.secret, port: config.port, onChat: enqueue,
  onState: state => { logState = state; console.log(`Log: ${state}`); },
}) : new Speech();

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);
const commands = [
  command('join', 'Join your voice channel and start reading Deadlock chat'),
  command('leave', 'Disconnect and stop reading chat'),
  command('pause', 'Stop reading new messages'),
  command('resume', 'Resume reading new messages'),
  command('skip', 'Skip the current message'),
  command('status', 'Show the bot and chat reader status'),
  command('test', 'Play a test message in your voice channel'),
  command('volume', 'Set speech volume').addIntegerOption(option => option.setName('percent').setDescription('Volume from 0 to 100').setMinValue(0).setMaxValue(100).setRequired(true)),
  command('speed', 'Set speech speed').addIntegerOption(option => option.setName('rate').setDescription('Rate from -10 (slow) to 10 (fast)').setMinValue(-10).setMaxValue(10).setRequired(true)),
  command('voice', 'Choose a Windows voice or automatic voices').addStringOption(option => option.setName('name').setDescription('Voice name or auto').setAutocomplete(true).setRequired(true)),
  command('ownchat', 'Include messages you send in Deadlock').addBooleanOption(option => option.setName('enabled').setDescription('Read your own messages').setRequired(true)),
  command('translate', 'Translate Cyrillic chat to English using the configured LibreTranslate service').addBooleanOption(option => option.setName('enabled').setDescription('Enable translation').setRequired(true)),
].map(builder => builder.toJSON());

function clearQueue() {
  generation++;
  queue.length = 0;
  player.stop(true);
}

function enqueue(chat) {
  if (!connection || connection.state.status !== VoiceConnectionStatus.Ready || settings.paused) return false;
  if (!settings.ownChat && chat.sender === 'You (local)') return false;
  if (queue.length >= maxQueue) queue.shift();
  queue.push({ ...chat, received: Date.now() });
  void pump();
  return true;
}

async function translate(message) {
  if (!settings.translate || !config.translateUrl || !/\p{Script=Cyrillic}/u.test(message)) return message;
  try {
    const response = await fetch(`${config.translateUrl.replace(/\/$/, '')}/translate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(1500),
      body: JSON.stringify({ q: message, source: 'auto', target: 'en', format: 'text', api_key: config.translateKey || undefined }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    return typeof result.translatedText === 'string' && result.translatedText.trim() ? result.translatedText : message;
  } catch (error) {
    console.warn(`Translation unavailable: ${error.message}`);
    return message;
  }
}

async function pump() {
  if (processing || player.state.status !== AudioPlayerStatus.Idle || !connection || settings.paused) return;
  processing = true;
  try {
    while (queue.length && connection && !settings.paused && player.state.status === AudioPlayerStatus.Idle) {
      const chat = queue.shift();
      if (Date.now() - chat.received > 15000) continue;
      const current = generation;
      try {
        const text = await translate(chat.message.slice(0, 300));
        if (current !== generation) continue;
        const message = `${chat.sender.slice(0, 60)} says ${text.slice(0, 300)}`;
        const voice = settings.voice === 'auto' ? speech.voiceFor(chat.sender, text) : settings.voice;
        const audio = await speech.synthesize(message, { voice, volume: settings.volume, rate: settings.rate });
        if (current !== generation || !connection || connection.state.status !== VoiceConnectionStatus.Ready || settings.paused) continue;
        // Discord's raw input requires signed 16-bit little-endian stereo PCM at 48 kHz.
        player.play(createAudioResource(Readable.from([audio]), { inputType: StreamType.Raw }));
      } catch (error) { console.error(`Speech failed: ${error.message}`); }
    }
  } finally { processing = false; }
}

player.on(AudioPlayerStatus.Idle, () => void pump());
player.on('error', error => { console.error(`Audio playback failed: ${error.message}`); void pump(); });

function disconnect() {
  clearQueue();
  const previous = connection;
  connection = undefined;
  previous?.destroy();
}

async function join(channel) {
  disconnect();
  const next = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: true });
  connection = next;
  next.subscribe(player);
  next.on('error', error => console.error(`Voice connection: ${error.message}`));
  next.on(VoiceConnectionStatus.Disconnected, async () => {
    clearQueue();
    try {
      await Promise.race([entersState(next, VoiceConnectionStatus.Signalling, 5000), entersState(next, VoiceConnectionStatus.Connecting, 5000)]);
    } catch {
      if (connection === next) disconnect();
    }
  });
  next.on(VoiceConnectionStatus.Destroyed, () => {
    if (connection === next) { connection = undefined; clearQueue(); }
  });
  try {
    await entersState(next, VoiceConnectionStatus.Ready, 20000);
    settings.paused = false;
  } catch (error) {
    if (connection === next) disconnect();
    throw new Error('Could not connect to voice. Check Connect and Speak permissions and try again.', { cause: error });
  }
}

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.guildId !== config.guildId || interaction.user.id !== config.ownerId) {
    if (interaction.isAutocomplete()) await interaction.respond([]).catch(() => {});
    else if (interaction.isChatInputCommand()) await interaction.reply({ content: 'Only the configured bot operator can use these commands.', flags: 64 }).catch(() => {});
    return;
  }
  if (interaction.isAutocomplete() && interaction.commandName === 'voice') {
    const filter = interaction.options.getFocused().toLowerCase();
    const names = ['auto', ...speech.voices.map(voice => voice.name)];
    await interaction.respond(names.filter(name => name.toLowerCase().includes(filter)).slice(0, 25).map(name => ({ name, value: name }))).catch(() => {});
    return;
  }
  if (!interaction.isChatInputCommand()) return;
  try {
    await interaction.deferReply({ flags: 64 });
    let reply;
    switch (interaction.commandName) {
      case 'join': {
        const channel = interaction.guild.voiceStates.cache.get(interaction.user.id)?.channel;
        if (channel?.type !== ChannelType.GuildVoice) { reply = 'Join a regular Discord voice channel first.'; break; }
        await join(channel);
        reply = `Connected to ${channel.name}. Listening for new Deadlock chat.`;
        break;
      }
      case 'leave': disconnect(); reply = 'Disconnected.'; break;
      case 'pause': settings.paused = true; clearQueue(); reply = 'Chat reading paused.'; break;
      case 'resume': settings.paused = false; reply = 'Chat reading resumed.'; break;
      case 'skip': generation++; player.stop(true); reply = 'Skipped.'; break;
      case 'volume': settings.volume = interaction.options.getInteger('percent'); reply = `Volume: ${settings.volume}%.`; break;
      case 'speed': settings.rate = interaction.options.getInteger('rate'); reply = `Speech rate: ${settings.rate}.`; break;
      case 'voice': {
        const name = interaction.options.getString('name');
        if (name !== 'auto' && !speech.voices.some(voice => voice.name === name)) { reply = 'Choose an installed voice from the autocomplete list.'; break; }
        settings.voice = name;
        reply = `Voice: ${name}.`;
        break;
      }
      case 'ownchat': settings.ownChat = interaction.options.getBoolean('enabled'); reply = `Own messages: ${settings.ownChat ? 'on' : 'off'}.`; break;
      case 'translate': {
        const enabled = interaction.options.getBoolean('enabled');
        if (enabled && !config.translateUrl) { reply = 'Configure LIBRETRANSLATE_URL in .env and restart the bot first.'; break; }
        settings.translate = enabled;
        reply = `Translation: ${settings.translate ? 'on' : 'off'}.`;
        break;
      }
      case 'test': reply = config.remote && !speech.connected ? 'The gaming PC companion is offline.' : enqueue({ sender: 'Deadlock TTS', message: 'This is a voice test. Push mid!' }) ? 'Test message queued.' : 'Use /join and /resume first.'; break;
      case 'status': reply = `Voice: ${connection?.state.status ?? 'disconnected'}\nLog: ${logState}\nPaused: ${settings.paused}\nQueued: ${queue.length}\nVoice setting: ${settings.voice}\nVolume: ${settings.volume}%\nTranslation: ${settings.translate ? 'enabled' : 'disabled'}`; break;
      default: reply = 'Unknown command.';
    }
    await interaction.editReply(reply);
  } catch (error) {
    console.error(`Command failed: ${error.message}`);
    if (interaction.deferred) await interaction.editReply(error.message).catch(() => {});
  }
});

async function registerCommands(guild) {
  await guild.commands.set(commands);
  console.log(`Registered ${commands.length} commands in ${guild.name}. Use /join in Discord.`);
}

client.on(Events.GuildCreate, guild => {
  if (guild.id === config.guildId) registerCommands(guild).catch(error => console.error(`Command registration failed: ${error.message}`));
});

client.once(Events.ClientReady, async ready => {
  console.log(`Connected as ${ready.user.tag}`);
  console.log(`Invite: https://discord.com/oauth2/authorize?client_id=${ready.user.id}&scope=bot%20applications.commands&permissions=3148800`);
  try {
    const guild = await client.guilds.fetch(config.guildId);
    await registerCommands(guild);
  } catch (error) { console.error(`Could not register guild commands. Invite the bot to the configured server. (${error.message})`); }
});

function shutdown() {
  abort.abort();
  disconnect();
  speech.close();
  client.destroy();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
try {
  await speech.ready();
  if (config.remote) {
    logState = 'companion offline';
    console.log(`Listening for authenticated companions on port ${config.port}.`);
  } else {
    console.log(`Loaded ${speech.voices.length} Windows voices. Watching ${config.logPath}`);
    const follow = followLog(config.logPath, line => {
      const chat = parseChatLine(line);
      if (chat) enqueue(chat);
      else if (line.includes('[DLCHATLOG]') && line.includes('loaded')) console.log('Deadlock chat logger detected.');
    }, { signal: abort.signal, onState: state => { logState = state; console.log(`Log: ${state}`); } });
    follow.catch(error => { console.error(`Chat reader failed: ${error.message}`); shutdown(); process.exitCode = 1; });
  }
  await client.login(config.token);
} catch (error) {
  shutdown();
  console.error(`Startup failed: ${error.message}`);
  process.exitCode = 1;
}
