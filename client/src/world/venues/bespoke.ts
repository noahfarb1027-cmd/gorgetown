/**
 * Facility shells that a bespoke venue model (venues/*.ts) replaces: buildings.ts keeps them in byFac (places,
 * quests, markers still resolve) but neither draws them nor makes them solid. Dependency-free on purpose.
 */
export const BESPOKE_FACS = new Set(["2603B"]); // Schoellkopf Crescent
export function isBespokeShell(fac: string | null | undefined): boolean { return !!fac && BESPOKE_FACS.has(fac); }
