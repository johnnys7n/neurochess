import type { Option } from "./model.ts";
export type Memory = {
  bias: Record<string, number>;
  n: number;
  baseline: number;
};
export type Choice = {
  context: string;
  base: Option[];
  probs: Option[];
  selected: string;
  explored: boolean;
};
export type History = {
  reward: number;
  choice: Choice;
  adaptive: boolean;
  after: Option[];
  line: string;
};
export type Data = { games: History[]; memory: Record<string, Memory> };
export const empty = (): Data => ({ games: [], memory: {} });
// Keep IndexedDB compatible with existing games. Only one context crosses
// the Python boundary. The full history stays in browser storage.
type Runtime = {
  runPython(source: string): unknown;
  globals: { get(name: string): unknown };
};
type Call = (payload: string) => string;
let decide: Call, complete: Call, pick: Call;
export let explore: number;

export function bindPolicy(runtime: Runtime, source: string, adapter: string) {
  runtime.runPython(source);
  runtime.runPython(adapter);
  explore = Number(runtime.globals.get("EXPLORATION"));
  decide = runtime.globals.get("decide_json") as Call;
  complete = runtime.globals.get("finish_json") as Call;
  pick = runtime.globals.get("sample_json") as Call;
}

export function sample(options: Option[], rand = Math.random): string {
  return pick(JSON.stringify([options, rand()]));
}

export function opening(
  data: Data,
  options: Option[],
  context: string,
  adaptive: boolean,
  rand = Math.random,
): Choice {
  const draws = adaptive ? [rand(), rand()] : [rand()];
  return JSON.parse(
    decide(
      JSON.stringify([options, context, data.memory[context], adaptive, draws]),
    ),
  );
}

export function finish(
  data: Data,
  choice: Choice,
  adaptive: boolean,
  reward: number,
  line: string,
) {
  const context = choice.context;
  const { memory, after } = JSON.parse(
    complete(JSON.stringify([choice, data.memory[context], reward, adaptive])),
  );
  if (adaptive) data.memory[context] = memory;
  data.games.push({ reward, choice, adaptive, after, line });
}
