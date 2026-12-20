import test from "node:test";
import assert from "node:assert/strict";
import { bindPolicy, empty, opening, finish, sample } from "../src/policy.ts";
import { loadMicroPython } from "@micropython/micropython-webassembly-pyscript";
import { readFileSync } from "node:fs";
bindPolicy(
  await loadMicroPython(),
  readFileSync("neurochess/policy.py", "utf8"),
  readFileSync("src/browser_policy.py", "utf8"),
);
const base = ["c7c5", "e7e5", "e7e6", "g8f6"].map((uci, i) => ({
  uci,
  p: [0.42, 0.26, 0.22, 0.1][i],
}));
test("adaptive results update only the chosen context, with a running baseline", () => {
  for (const reward of [1, 0, -1]) {
    const d = empty(),
      c = opening(d, base, "5/e4", true, () => 0.2);
    assert.equal(c.selected, "c7c5");
    assert.equal(c.explored, false);
    assert.deepEqual(d, empty());
    finish(d, c, true, reward, "e4 c5");
    const saved = JSON.parse(JSON.stringify(d));
    assert.equal(saved.memory["5/e4"].baseline, reward);
    const rematch = opening(saved, base, "5/e4", true, () => 0.2);
    assert.equal(Math.sign(rematch.probs[0].p - c.probs[0].p), reward);
    assert.deepEqual(
      opening(saved, base, "1/e4", true, () => 0.2).probs,
      c.probs,
    );
    assert.deepEqual(
      opening(saved, base, "5/e4", false, () => 0.2).probs,
      c.probs,
    );
    finish(saved, rematch, true, -reward, "e4 c5");
    assert.equal(saved.memory["5/e4"].baseline, 0);
  }
});
test("uniform exploration is limited to top three, frozen mode never trains", () => {
  const d = empty();
  const random = [0.01, 0.9999];
  const c = opening(d, base, "1/e4", true, () => random.shift());
  assert.equal(c.selected, "e7e6");
  assert.equal(c.explored, true);
  const fixed = opening(d, base, "1/e4", false, () => 0.01);
  finish(d, fixed, false, 1, "e4 c5");
  assert.deepEqual(d.memory, {});
  assert.equal(d.games.length, 1);
});

test("the browser runs the Python learner and reads older saved memory", () => {
  const data = empty();
  data.memory["5/e4"] = { bias: { c7c5: -1, e7e5: 1 }, n: 2, baseline: 0 };
  const result = opening(data, base, "5/e4", true, () => 0.4);
  assert.equal(result.selected, "e7e5");
  assert.equal(
    sample(base, () => 0.99),
    "g8f6",
  );
  finish(data, result, true, 1, "e4 e5");
  assert.equal(data.memory["5/e4"].n, 3);
  assert.ok(data.games[0].after[1].p > result.probs[1].p);
});
