/** Sound-bank generation off the main thread (audio/ambient.ts): posts each item back as soon as it is made. */
import { BEDS, SURFACES, bedRaw, birdsRaw, stepsRaw, type Raw } from "./synth";

export type BankItem = { kind: "steps"; surface: (typeof SURFACES)[number]; raws: Raw[] } | { kind: "bed"; bed: (typeof BEDS)[number]; raws: Raw[] } | { kind: "birds"; raws: Raw[] } | { kind: "done" } | { kind: "error"; error: string };

const post = (m: BankItem) => {
  const tr: Transferable[] = [];
  if ("raws" in m) for (const r of m.raws) for (const c of r.chs) tr.push(c.buffer);
  (self as unknown as Worker).postMessage(m, tr);
};
self.onmessage = () => {
  try {
    for (const surface of SURFACES) post({ kind: "steps", surface, raws: stepsRaw(surface) });
    for (const bed of BEDS) post({ kind: "bed", bed, raws: [bedRaw(bed)] });
    post({ kind: "birds", raws: birdsRaw() });
    post({ kind: "done" });
  } catch (e) { post({ kind: "error", error: String(e) }); }
};
