import {
  ActionRowBuilder,
  ApplicationIntegrationType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ButtonInteraction,
  type Channel,
  type ChatInputCommandInteraction,
} from "discord.js";
import { fetchAllStatuses, type BillboardStatus, type Region } from "./realty.ts";
import { guildState, loadState, saveState, type GuildState } from "./store.ts";
import { planSync } from "./sync.ts";

const TOKEN = process.env.DISCORD_TOKEN;
if (!TOKEN) throw new Error("DISCORD_TOKEN is not set");
const POLL_MS = Number(process.env.POLL_INTERVAL_MINUTES ?? 5) * 60_000;
const DATA_FILE = process.env.DATA_FILE ?? "data/state.json";
const BUTTON_PREFIX = "complete:";

const state = await loadState(DATA_FILE);
let lastStatuses = new Map<number, BillboardStatus>();

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch((err) => console.error(err));
  return run;
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const command = new SlashCommandBuilder()
  .setName("billboard-channel")
  .setDescription("Set the channel where unrented billboards are posted")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild)
  .addChannelOption((opt) =>
    opt
      .setName("channel")
      .setDescription("Channel to post unrented billboards in")
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setRequired(true),
  );

const REQUIRED_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];

function missingPermissions(channel: Channel): string[] {
  if (channel.isDMBased() || !client.user) return [];
  const perms = channel.permissionsFor(client.user);
  return perms ? perms.missing(REQUIRED_PERMISSIONS) : ["ViewChannel"];
}

function billboardMessage(billboard: number, region: Region) {
  const lease = region.leasehold;
  const embed = new EmbedBuilder()
    .setTitle(`Billboard ${billboard} is not rented`)
    .setColor(0xf5a97f)
    .addFields(
      { name: "Location", value: `\`\`\`\n/gps ${region.worldGuardRegionId}\n\`\`\`` },
      ...(lease
        ? [
            { name: "Price", value: `$${lease.price}`, inline: true },
            { name: "Lease", value: `${lease.durationSeconds / 86_400} days`, inline: true },
            { name: "Landlord", value: lease.landlord.name, inline: true },
          ]
        : []),
    );
  const button = new ButtonBuilder()
    .setCustomId(`${BUTTON_PREFIX}${billboard}`)
    .setLabel("Mark completed")
    .setStyle(ButtonStyle.Success);
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
  };
}

async function deleteMessage(channelId: string | null, messageId: string | null) {
  if (!channelId || !messageId) return;
  try {
    const channel = await client.channels.fetch(channelId);
    if (channel?.isTextBased()) await channel.messages.delete(messageId);
  } catch {
    // already gone or channel inaccessible
  }
}

async function syncGuild(guild: GuildState, statuses: Map<number, BillboardStatus>) {
  if (!guild.channelId) return;
  const channel = await client.channels.fetch(guild.channelId).catch(() => null);
  if (!channel?.isSendable()) {
    console.error(`Cannot access channel ${guild.channelId}`);
    return;
  }
  const missing = missingPermissions(channel);
  if (missing.length) {
    console.error(`Missing permissions in channel ${guild.channelId}: ${missing.join(", ")}`);
    return;
  }
  for (const action of planSync(guild, statuses)) {
    if (action.type === "clear") {
      await deleteMessage(guild.channelId, action.messageId);
      delete guild.billboards[action.billboard];
      continue;
    }
    const status = statuses.get(action.billboard);
    if (status?.kind !== "available") continue;
    const message = await channel.send(billboardMessage(action.billboard, status.region));
    guild.billboards[action.billboard] = { messageId: message.id, completed: false };
    await saveState(DATA_FILE, state);
  }
  await saveState(DATA_FILE, state);
}

async function poll() {
  lastStatuses = await fetchAllStatuses();
  for (const guildId of Object.keys(state.guilds)) {
    if (!client.guilds.cache.has(guildId)) continue;
    await syncGuild(state.guilds[guildId], lastStatuses).catch((err) =>
      console.error(`Sync failed for guild ${guildId}:`, err),
    );
  }
}

async function handleSetChannel(interaction: ChatInputCommandInteraction<"cached">) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const channel = interaction.options.getChannel("channel", true);
  const missing = missingPermissions(channel);
  if (missing.length) {
    await interaction.editReply(
      `I need these permissions in ${channel} first: ${missing.join(", ")}.`,
    );
    return;
  }
  await serial(async () => {
    const guild = guildState(state, interaction.guildId);
    for (const entry of Object.values(guild.billboards)) {
      await deleteMessage(guild.channelId, entry.messageId);
      entry.messageId = null;
    }
    guild.channelId = channel.id;
    await saveState(DATA_FILE, state);
    await syncGuild(guild, lastStatuses);
  });
  await interaction.editReply(`Unrented billboards will be posted in ${channel}.`);
}

async function handleComplete(interaction: ButtonInteraction<"cached">) {
  const billboard = interaction.customId.slice(BUTTON_PREFIX.length);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await serial(async () => {
    const guild = guildState(state, interaction.guildId);
    guild.billboards[billboard] = { messageId: null, completed: true };
    await saveState(DATA_FILE, state);
  });
  await interaction.message.delete().catch(() => undefined);
  await interaction.editReply(`Billboard ${billboard} marked completed.`);
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.inCachedGuild()) return;
  try {
    if (interaction.isChatInputCommand() && interaction.commandName === command.name) {
      await handleSetChannel(interaction);
    } else if (interaction.isButton() && interaction.customId.startsWith(BUTTON_PREFIX)) {
      await handleComplete(interaction);
    }
  } catch (err) {
    console.error("Interaction failed:", err);
  }
});

client.on(Events.GuildDelete, (guild) => {
  void serial(async () => {
    delete state.guilds[guild.id];
    await saveState(DATA_FILE, state);
  });
});

client.once(Events.ClientReady, async (ready) => {
  console.log(`Logged in as ${ready.user.tag}`);
  await ready.application.commands.set([command.toJSON()]);
  console.log(`Registered /${command.name}`);
  void serial(poll);
  setInterval(() => void serial(poll), POLL_MS);
});

await client.login(TOKEN);
