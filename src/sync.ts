import type { BillboardStatus } from "./realty.ts";
import type { GuildState } from "./store.ts";

export type Action =
  | { type: "post"; billboard: number }
  | { type: "clear"; billboard: number; messageId: string | null };

export function planSync(guild: GuildState, statuses: Map<number, BillboardStatus>): Action[] {
  const actions: Action[] = [];
  for (const [billboard, status] of statuses) {
    const entry = guild.billboards[billboard];
    if (status.kind === "rented" && entry) {
      actions.push({ type: "clear", billboard, messageId: entry.messageId });
    }
    if (status.kind === "available" && !entry?.messageId && !entry?.completed) {
      actions.push({ type: "post", billboard });
    }
  }
  return actions;
}
