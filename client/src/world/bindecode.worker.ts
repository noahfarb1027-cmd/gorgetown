/** Fetches and decodes one pre-compressed campus buffer (*.enc.bin) off the main thread: see campusenc.ts. */
import { decodePayload, gunzip, isGzip, transferables } from "./campusenc";

self.onmessage = async (e: MessageEvent<{ url: string }>) => {
  try {
    const r = await fetch(e.data.url);
    if (!r.ok || (r.headers.get("content-type") ?? "").includes("html")) throw new Error(`${e.data.url}: ${r.status}`);
    let b: Uint8Array = new Uint8Array(await r.arrayBuffer());
    if (isGzip(b)) b = await gunzip(b); // (a host that set Content-Encoding itself already unpacked it)
    const d = decodePayload(b);
    (self as unknown as Worker).postMessage({ ok: true, d }, transferables(d));
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(err) });
  }
};
