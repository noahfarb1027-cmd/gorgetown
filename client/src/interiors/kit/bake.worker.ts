/** Interior light bake off the main thread (see bakeworker.ts). */
import { bakeCore, type BakeBucket } from "./bakecore";
import type { BakeLight, BakeOpts } from "./builder";

self.onmessage = (e: MessageEvent<{ id: number; buckets: BakeBucket[]; lights: BakeLight[]; o: BakeOpts }>) => {
  const { id, buckets, lights, o } = e.data;
  try {
    const res = bakeCore(buckets, lights, o);
    const out = buckets.map((b) => ({ cd: b.cd as Float64Array, cn: b.cn as Float64Array }));
    const tr: Transferable[] = [];
    for (const q of out) tr.push(q.cd.buffer, q.cn.buffer);
    if (res) tr.push(res.vol.data.buffer);
    (self as unknown as Worker).postMessage({ id, out, res }, tr);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
