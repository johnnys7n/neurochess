import * as ort from "onnxruntime-web/wasm";
import { encode, decode } from "./model.ts";
ort.env.wasm.numThreads = 1;
if (import.meta.env.DEV)
  ort.env.wasm.wasmPaths = {
    wasm: new URL("./ort-wasm-simd-threaded.wasm", self.location.href).href,
  };
ort.env.logLevel = "error";
let session: ort.InferenceSession;
async function init() {
  const url = new URL(
    import.meta.env.BASE_URL + "maia-rapid.onnx",
    self.location.origin,
  );
  const cache = await globalThis.caches
    ?.open("neurochess-model-1")
    .catch(() => null);
  let response = await cache?.match(url);
  if (!response) {
    response = await fetch(url);
    if (!response.ok) throw Error("Model download failed");
    if (cache) cache.put(url, response.clone()).catch(() => {});
  }
  session = await ort.InferenceSession.create(
    new Uint8Array(await response.arrayBuffer()),
    { executionProviders: ["wasm"] },
  );
}
const ready = init()
  .then(() => self.postMessage({ ready: true }))
  .catch((error) => {
    console.error(error);
    self.postMessage({ error: true });
  });
self.onmessage = async ({ data: { id, fen, legal, skill } }) => {
  try {
    await ready;
    const result = await session.run({
      board: new ort.Tensor("float32", encode(fen), [1, 18, 8, 8]),
      skill: new ort.Tensor("int64", BigInt64Array.of(BigInt(skill)), [1]),
    });
    self.postMessage({
      id,
      options: decode(fen, legal, result.logits.data as Float32Array),
    });
  } catch (error) {
    console.error(error);
    self.postMessage({ error: true });
  }
};
