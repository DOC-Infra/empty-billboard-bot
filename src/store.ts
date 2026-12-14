import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export interface BillboardEntry {
  messageId: string | null;
  completed: boolean;
}

export interface GuildState {
  channelId: string | null;
  billboards: Record<string, BillboardEntry>;
}

export interface State {
  guilds: Record<string, GuildState>;
}

export async function loadState(path: string): Promise<State> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as State;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { guilds: {} };
    throw err;
  }
}

export async function saveState(path: string, state: State): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2));
  await rename(tmp, path);
}

export function guildState(state: State, guildId: string): GuildState {
  state.guilds[guildId] ??= { channelId: null, billboards: {} };
  return state.guilds[guildId];
}
