import moves from "./moves.json" with { type: "json" };
const indices = new Map(moves.map((m, i) => [m, i]));
export type Option = { uci: string; p: number };

// Maia always sees its pieces as white. With Black to move, flip ranks and swap colors.
export function encode(fen: string) {
  const [layout, turn, castle, ep] = fen.split(" ");
  const black = turn === "b",
    input = new Float32Array(18 * 64);
  layout.split("/").forEach((row, r) => {
    let col = 0;
    for (const token of row) {
      if (+token) {
        col += +token;
        continue;
      }
      const plane =
        "pnbrqk".indexOf(token.toLowerCase()) +
        ((token === token.toLowerCase()) === black ? 0 : 6);
      input[plane * 64 + (black ? r : 7 - r) * 8 + col++] = 1;
    }
  });
  input.fill(1, 12 * 64, 13 * 64);
  Array.from(black ? "kqKQ" : "KQkq").forEach((k, i) => {
    if (castle.includes(k)) input.fill(1, (13 + i) * 64, (14 + i) * 64);
  });
  if (ep !== "-")
    input[
      17 * 64 +
        (black ? 8 - Number(ep[1]) : Number(ep[1]) - 1) * 8 +
        ep.charCodeAt(0) -
        97
    ] = 1;
  return input;
}
export function normalize(values: number[]) {
  const max = Math.max(...values);
  const w = values.map((v) => Math.exp(v - max));
  const sum = w.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(sum) || !sum) throw Error("Invalid distribution");
  return w.map((v) => v / sum);
}
export function decode(
  fen: string,
  legal: string[],
  logits: Float32Array,
): Option[] {
  const black = fen.split(" ")[1] === "b";
  const p = normalize(
    legal.map((uci) => {
      const idx = indices.get(
        black ? uci.replace(/[1-8]/g, (rank) => String(9 - Number(rank))) : uci,
      );
      if (idx === undefined) throw Error("Unknown move " + uci);
      return logits[idx];
    }),
  );
  return legal.map((uci, i) => ({ uci, p: p[i] })).sort((a, b) => b.p - a.p);
}
