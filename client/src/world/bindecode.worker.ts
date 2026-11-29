/** Unpacks and decodes one pre-compressed campus buffer (*.enc.bin) off the main thread: see campusenc.ts. */
import { decodePayload, gunzip, isGzip, transferables } from "./campusenc";

/** `buf`: the downloaded file (bindecode.ts fetches it on the main thread, where a preload can serve it). */
self.onmessage = async (e: MessageEvent<{ url: string; buf: ArrayBuffer }>) => {
  try {
    let b: Uint8Array = new Uint8Array(e.data.buf);
    if (isGzip(b)) b = await gunzip(b); // (a host that set Content-Encoding itself already unpacked it)
    const d = decodePayload(b);
    (self as unknown as Worker).postMessage({ ok: true, d }, transferables(d));
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(err) });
  }
};
