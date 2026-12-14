import type { EvidenceCard } from "./schema";

// Per Worker isolate or Node process. Cache only the two public, unfiltered collections.
// No pending D1 promises (which are tied to the originating request).
export function cachePublicCards(
  read: (ids?: string[], evidenceOnly?: boolean) => Promise<EvidenceCard[]>,
  revision?: () => string,
) {
  const entries = new Map<boolean, { cards: EvidenceCard[]; expires: number; version?: string }>();
  return async (ids?: string[], evidenceOnly = false) => {
    if (ids !== undefined) return read(ids, evidenceOnly);
    const entry = entries.get(evidenceOnly);
    const version = revision?.();
    if (entry && entry.version === version && entry.expires > Date.now()) return entry.cards;
    const cards = await read(undefined, evidenceOnly);
    if (cards.length) entries.set(evidenceOnly, { cards, expires: Date.now() + 60_000, version });
    return cards;
  };
}
