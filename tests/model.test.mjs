import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import * as ort from "onnxruntime-web/wasm";
import fixtures from "./positions.json" with { type: "json" };
import { encode, decode } from "../src/model.ts";
test("Maia WASM probabilities match PyTorch on both sides at all levels", async () => {
  ort.env.wasm.numThreads = 1;
  const s = await ort.InferenceSession.create(
    new Uint8Array(readFileSync("public/maia-rapid.onnx")),
    { executionProviders: ["wasm"] },
  );
  try {
    let maxError = 0;
    for (const { fen, skill, probabilities } of fixtures) {
      const moves = new Chess(fen).moves({ verbose: true }).map((m) => m.lan);
      const result = await s.run({
        board: new ort.Tensor("float32", encode(fen), [1, 18, 8, 8]),
        skill: new ort.Tensor("int64", BigInt64Array.of(BigInt(skill)), [1]),
      });
      const options = decode(fen, moves, result.logits.data);
      assert.equal(options.length, Object.keys(probabilities).length);
      assert.ok(Math.abs(options.reduce((a, b) => a + b.p, 0) - 1) < 1e-6);
      for (const { uci, p } of options)
        maxError = Math.max(maxError, Math.abs(p - probabilities[uci]));
    }
    console.log(
      "Max absolute difference over " + fixtures.length + " cases:",
      maxError,
    );
    assert.ok(maxError < 0.002);
  } finally {
    await s.release();
  }
});
test("legal action mapping supports promotions, en passant, and castling", () => {
  for (const fen of [
    "4k3/P7/8/8/8/8/8/4K3 w - - 0 1",
    "4k3/8/8/8/8/8/1p6/4K3 b - - 0 1",
    "r3k2r/8/8/8/3Pp3/8/8/R3K2R b KQkq d3 0 1",
  ]) {
    const moves = new Chess(fen).moves({ verbose: true }).map((m) => m.lan);
    const output = decode(fen, moves, new Float32Array(2000));
    assert.deepEqual(
      output.map((m) => m.uci),
      moves,
    );
  }
});
