# Billboard Bot

A Discord bot that posts every unrented billboard in the Reveille world (DemocracyCraft) to a channel, so someone can follow up on each one. Each post has a **Mark completed** button that hides the billboard until it is rented and then becomes free again.

## How it works

1. Every `POLL_INTERVAL_MINUTES` (default 5), the bot fetches billboards 1-37 from the realty API, one at a time:
   `https://realty.democracycraft.net/v1/region?world=Reveille&region=billboardNN`.
   Region names are zero-padded (`billboard01` ... `billboard09`, `billboard10` ... `billboard37`).
2. Each billboard is classified:
   - **rented**: the lease has a tenant (`leasehold.tenant` is not null)
   - **available**: the region exists and has no tenant
   - **unknown**: the request failed, timed out (10s), or the region was not found
3. For each server with a configured channel:
   - An **available** billboard with no post and not marked completed gets a new post.
   - A **rented** billboard has its post deleted (if any) and its completed flag cleared, so it is posted again once it is free.
   - An **unknown** billboard is left as it is, so a brief API outage never deletes or duplicates posts.
4. Clicking **Mark completed** deletes the post and marks the billboard completed for that server. It stays hidden until the bot sees it rented.

Each post shows the billboard number, a copyable `/gps billboardNN` command, the price, the lease length and the landlord.

All work (polling, slash commands, button clicks) runs through a single queue, so they never change state at the same time.

## Setup

### 1. Discord application

In the [Developer Portal](https://discord.com/developers/applications):

- Create an application, add a bot, and copy the bot token. No privileged intents are needed.
- Under **Installation**, enable **Guild Install** and give the default install settings the scopes `bot` and `applications.commands` with permissions `19456` (View Channel, Send Messages, Embed Links).
- Invite the bot to your server with that install link.

### 2. Run it

Requires Node.js 24+ (it runs TypeScript directly) and pnpm.

```sh
cp .env.example .env   # then fill in DISCORD_TOKEN
pnpm install
pnpm start
```

The process must stay running (VPS, home server, etc.). It holds a live connection to Discord, so serverless hosts won't work.

### 3. Choose the channel

In the server, someone with **Manage Server** runs:

```
/billboard-channel channel:#your-channel
```

The bot checks it has View Channel, Send Messages and Embed Links there and says which are missing if not. It then posts all unrented billboards.

Running the command again (same or different channel) deletes the bot's existing posts and reposts them in the chosen channel. Billboards already marked completed stay hidden. Use this to refresh posts after changing the post format.

## Configuration

Set in `.env`:

| Variable | Default | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | (required) | Bot token |
| `POLL_INTERVAL_MINUTES` | `5` | How often to check the realty API |
| `DATA_FILE` | `data/state.json` | Where state is saved |

## State

State is a JSON file, written atomically (temp file + rename) after each change, so a restart never causes duplicate posts. Per server, it stores the channel ID plus, for each tracked billboard, the post's message ID and whether it was marked completed:

```json
{
  "guilds": {
    "<guildId>": {
      "channelId": "<channelId>",
      "billboards": {
        "2": { "messageId": "<messageId>", "completed": false },
        "7": { "messageId": null, "completed": true }
      }
    }
  }
}
```

When the bot is removed from a server, that server's state is deleted.

## Code layout

| File | Purpose |
| --- | --- |
| `src/index.ts` | Discord client: slash command, posts, button handler, permission checks, polling loop |
| `src/realty.ts` | Realty API client, region naming, rented/available classification |
| `src/sync.ts` | `planSync`: decides which billboards to post or clear for a server |
| `src/store.ts` | Loads and saves the JSON state file |
| `src/sync.test.ts` | Unit tests for region naming, classification and sync planning |

## Development

```sh
pnpm typecheck   # tsc, no emit
pnpm test        # node --test
```

## Known limitations

- Anyone who can see the channel can click **Mark completed**. Restrict channel access if needed.
- If a post is deleted by hand instead of with the button, it is not reposted until that billboard is rented and freed again.
- Discord bots cannot add a copy-to-clipboard button, so the `/gps` command is shown in a code block for easy selection (long-press to copy on mobile).
- If the `/billboard-channel` command doesn't appear after a restart, fully reload Discord (Ctrl+R / Cmd+R) to clear its command cache.
