import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, regionId, type BillboardStatus, type Region } from "./realty.ts";
import type { GuildState } from "./store.ts";
import { planSync } from "./sync.ts";

function region(tenant: string | null): Region {
  return {
    worldGuardRegionId: "billboard1",
    state: tenant ? "LEASED" : "FOR_LEASE",
    leasehold: {
      landlord: { name: "DCGovernment" },
      tenant: tenant ? { name: tenant } : null,
      price: 500,
      durationSeconds: 604800,
    },
  };
}

const available = classify(region(null));
const rented = classify(region("someone"));
const unknown: BillboardStatus = { kind: "unknown" };

function guild(billboards: GuildState["billboards"] = {}): GuildState {
  return { channelId: "c", billboards };
}

test("classify uses the tenant", () => {
  assert.equal(available.kind, "available");
  assert.equal(rented.kind, "rented");
});

test("regionId zero-pads single digits", () => {
  assert.equal(regionId(2), "billboard02");
  assert.equal(regionId(37), "billboard37");
});

test("posts available billboards with no entry", () => {
  assert.deepEqual(planSync(guild(), new Map([[1, available]])), [{ type: "post", billboard: 1 }]);
});

test("does not repost a billboard already posted or completed", () => {
  const g = guild({
    1: { messageId: "m", completed: false },
    2: { messageId: null, completed: true },
  });
  assert.deepEqual(planSync(g, new Map([[1, available], [2, available]])), []);
});

test("clears posted and completed billboards once rented", () => {
  const g = guild({
    1: { messageId: "m", completed: false },
    2: { messageId: null, completed: true },
  });
  assert.deepEqual(planSync(g, new Map([[1, rented], [2, rented], [3, rented]])), [
    { type: "clear", billboard: 1, messageId: "m" },
    { type: "clear", billboard: 2, messageId: null },
  ]);
});

test("ignores unknown statuses", () => {
  const g = guild({ 1: { messageId: "m", completed: false } });
  assert.deepEqual(planSync(g, new Map([[1, unknown], [2, unknown]])), []);
});
