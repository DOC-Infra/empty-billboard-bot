const API_URL = "https://realty.democracycraft.net/v1/region";
const WORLD = "Reveille";

export const BILLBOARD_NUMBERS = Array.from({ length: 37 }, (_, i) => i + 1);

interface Party {
  name: string;
}

interface Leasehold {
  landlord: Party;
  tenant: Party | null;
  price: number;
  durationSeconds: number;
}

export interface Region {
  worldGuardRegionId: string;
  state: string;
  leasehold: Leasehold | null;
}

export type BillboardStatus =
  | { kind: "available"; region: Region }
  | { kind: "rented" }
  | { kind: "unknown" };

export function classify(region: Region): BillboardStatus {
  if (region.leasehold?.tenant) return { kind: "rented" };
  return { kind: "available", region };
}

export function regionId(billboard: number): string {
  return `billboard${String(billboard).padStart(2, "0")}`;
}

export async function fetchStatus(billboard: number): Promise<BillboardStatus> {
  const url = `${API_URL}?world=${WORLD}&region=${regionId(billboard)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { kind: "unknown" };
    return classify((await res.json()) as Region);
  } catch (err) {
    console.error(`Failed to fetch ${regionId(billboard)}:`, err);
    return { kind: "unknown" };
  }
}

export async function fetchAllStatuses(): Promise<Map<number, BillboardStatus>> {
  const statuses = new Map<number, BillboardStatus>();
  for (const n of BILLBOARD_NUMBERS) {
    statuses.set(n, await fetchStatus(n));
  }
  return statuses;
}
