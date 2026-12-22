#!/usr/bin/env node
// One key, one meaning (client/src/input/keymap.ts): no default key may be bound to two actions — every action there
// can be live at the same time (the snowball / Waterfall Run overlays sit on top of the campus keys). Also: the
// non-rebindable world keys (sit.ts SIT_KEY, dorm decorating, story dialogs) don't reuse an action's key where both
// are live. No browser: reads the source.   node scripts/qa/keys_unique.mjs
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../../client/src/input/keymap.ts", import.meta.url), "utf8");
const rows = [...src.matchAll(/\{ id: "(\w+)", label: "([^"]+)", group: "[^"]+", ctx: "(\w+)", def: \[([^\]]*)\]/g)]
  .map((m) => ({ id: m[1], label: m[2], ctx: m[3], keys: [...m[4].matchAll(/"([^"]+)"/g)].map((k) => k[1]) }));
let failed = 0;
const ok = (c, msg) => { console.log(`${c ? "PASS" : "FAIL"}  ${msg}`); if (!c) failed++; };
ok(rows.length >= 20, `parsed ${rows.length} actions`);
const by = new Map();
for (const r of rows) for (const k of r.keys) by.set(k, [...(by.get(k) ?? []), r.id]);
const dups = [...by].filter(([, v]) => v.length > 1);
ok(!dups.length, `no key bound to two actions${dups.length ? ": " + dups.map(([k, v]) => `${k} → ${v.join(" + ")}`).join("; ") : ""}`);
const throwKeys = rows.find((r) => r.id === "throw")?.keys ?? [], viewKeys = rows.find((r) => r.id === "view")?.keys ?? [];
ok(throwKeys.length && !throwKeys.some((k) => viewKeys.includes(k)), `snowball throw (${throwKeys}) and camera views (${viewKeys}) are different keys`);
ok(/conflicts\(id: ActionId, key: string\): ActionId\[\] \{\s*return ACTIONS\.filter\(\(a\) => a\.id !== id &&/.test(src), "rebinding checks conflicts across every action (not per context)");
const sit = /SIT_KEY = "(\w+)"/.exec(readFileSync(new URL("../../client/src/sit.ts", import.meta.url), "utf8"))?.[1];
ok(sit === rows.find((r) => r.id === "sit")?.keys[0], `sit.ts SIT_KEY (${sit}) is the keymap's sit key`);
console.log("\nkey table:"); for (const r of rows) console.log(`  ${r.keys.join(" / ").padEnd(24)} ${r.label}${r.ctx !== "campus" ? ` (${r.ctx})` : ""}`);
console.log(failed ? `\n${failed} check(s) failed` : "\nall key checks passed");
process.exit(failed ? 1 : 0);
