import "./style.css";
import pythonModule from "@micropython/micropython-webassembly-pyscript/micropython.mjs?url";
import pythonWasm from "@micropython/micropython-webassembly-pyscript/micropython.wasm?url";
import learnerSource from "../neurochess/policy.py?raw";
import adapterSource from "./browser_policy.py?raw";
import {
  createIcons,
  Lightbulb,
  Flag,
  RotateCcw,
  BrainCircuit,
  ChevronRight,
  History,
  VolumeX,
  Volume2,
  CircleHelp,
  X,
  createElement,
} from "lucide";
import { Chess, type Move } from "chess.js";
import { landscape, pieces } from "./art.ts";
import { makeBoard } from "./board.ts";
import {
  bindPolicy,
  empty,
  finish,
  opening,
  sample,
  type Choice,
  type Data,
  explore,
} from "./policy.ts";
import type { Option } from "./model.ts";
import { load, save } from "./store.ts";

const $ = (id: string) => document.getElementById(id)!;
const btn = (id: string) => $(id) as HTMLButtonElement;
createIcons({
  icons: {
    Lightbulb,
    Flag,
    RotateCcw,
    BrainCircuit,
    ChevronRight,
    History,
    VolumeX,
    CircleHelp,
    X,
  },
});
$("help").setAttribute("aria-label", "How to play");
const paint = () => landscape($("land") as HTMLCanvasElement);
paint();
window.addEventListener("resize", paint);

const modal = $("modal") as HTMLDialogElement;
function show(title: string, html: string) {
  $("title").textContent = title;
  $("body").innerHTML = html;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
$("close").onclick = () => modal.close();
modal.addEventListener("click", (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      modal.close();
  }
});
function confirmAction(
  title: string,
  info: string,
  action: string,
  fn: () => void,
) {
  show(
    title,
    "<p>" +
      info +
      '</p><div class="actions"><button id="cancel">Cancel</button><button class="primary" id="confirm">' +
      action +
      "</button></div>",
  );
  $("cancel").onclick = () => modal.close();
  $("confirm").onclick = () => {
    modal.close();
    fn();
  };
}

const chess = new Chess();
let data: Data = empty(),
  choice: Choice | undefined,
  skill = 5,
  adaptive = true,
  stored = true;
let busy = false,
  end = "",
  ready = false,
  failed = false,
  notice = "",
  request = 0,
  worker: Worker;
let candidates: Option[] = [],
  picked = "",
  latest = "";
let sound = false,
  audio: AudioContext | undefined;

function tone(notes: number[]) {
  if (!sound || !audio) return;
  const a = audio;
  notes.forEach((f, i) => {
    const source = a.createOscillator(),
      gain = a.createGain(),
      start = a.currentTime + i * 0.09;
    source.type = "square";
    source.frequency.value = f;
    source.connect(gain);
    gain.connect(a.destination);
    gain.gain.setValueAtTime(0.035, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
    source.start(start);
    source.stop(start + 0.14);
  });
}
$("sound").onclick = () => {
  audio ??= new AudioContext();
  void audio.resume();
  sound = !sound;
  $("sound").setAttribute("aria-pressed", String(sound));
  $("sound").replaceChildren(createElement(sound ? Volume2 : VolumeX));
  tone([440, 660]);
};
let started = false;
const canPlay = () => started && !end && !busy && chess.turn() === "w";
const board = makeBoard(chess, canPlay, (moves) => {
  if (moves.length === 1) {
    play(moves[0]);
    return;
  }
  show(
    "Promote a pawn",
    '<div class="actions">' +
      moves
        .map(
          (m) =>
            '<button id="promote-' +
            m.promotion +
            '" aria-label="Promote to ' +
            m.promotion +
            '"><img alt="" src="' +
            pieces["w" + m.promotion].toDataURL() +
            '"></button>',
        )
        .join("") +
      "</div>",
  );
  moves.forEach((m) => {
    $("promote-" + m.promotion).onclick = () => {
      modal.close();
      play(m);
    };
  });
});
function counts() {
  const n = (r: number) => data.games.filter((g) => g.reward === r).length;
  return [
    [n(-1), "win"],
    [n(0), "draw"],
    [n(1), "loss"],
  ]
    .map(
      ([num, label]) =>
        num + " " + label + (num === 1 ? "" : label === "loss" ? "es" : "s"),
    )
    .join(" · ");
}
function status() {
  const black = chess.turn() === "b";
  $("status").textContent =
    end ||
    (failed && black
      ? "AI offline"
      : busy
        ? black
          ? "Thinking…"
          : "Finding hint…"
        : chess.inCheck()
          ? "Check!"
          : "Your turn");
  $("message").textContent =
    notice ||
    (latest
      ? "Maia played " + latest + ". You play White."
      : "You play White. Make the first move.");
  $("mode").textContent = adaptive ? "Adaptive AI" : "Frozen AI";
  $("record").textContent = counts() + (!stored ? " · Session only" : "");
  $("robot").classList.toggle("thinking", busy);
  $("model").textContent = failed
    ? "Model offline"
    : ready
      ? "Maia-2 · On device"
      : "Loading Maia-2…";
  btn("resign").disabled = !!end || !choice || busy || black;
  btn("inside").disabled = !started;
  btn("hint").disabled = (!started && !failed) || !!end || busy;
  btn("hint").lastChild!.textContent = failed ? "Retry" : "Hint";
  $("restart").querySelector("span")!.textContent = end
    ? "Rematch"
    : "New game";
  for (const b of document.querySelectorAll<HTMLElement>("[data-skill]"))
    b.setAttribute("aria-pressed", String(Number(b.dataset.skill) === skill));
}
function persist() {
  save(data).catch(() => {
    stored = false;
    status();
  });
}
function reset() {
  request++;
  busy = false;
  choice = undefined;
  end = notice = latest = picked = "";
  candidates = [];
  chess.reset();
  board.played();
  status();
}
function switchGame(action: () => void) {
  const apply = () => {
    action();
    reset();
  };
  if (!end && chess.history().length)
    confirmAction(
      "Start over?",
      "This game will be discarded. Your rival will not learn from it.",
      "Start over",
      apply,
    );
  else {
    modal.close();
    apply();
  }
}
document.querySelectorAll<HTMLButtonElement>("[data-skill]").forEach(
  (b) =>
    (b.onclick = () => {
      if (Number(b.dataset.skill) !== skill)
        switchGame(() => (skill = Number(b.dataset.skill)));
    }),
);
$("restart").onclick = () => switchGame(() => {});
function complete(reward: number, reason: string) {
  end = reward === 0 ? "Draw" : reward < 0 ? "You won!" : "Maia won";
  notice = reason;
  if (choice) {
    finish(data, choice, adaptive, reward, chess.history().join(" "));
    persist();
  }
  tone(reward < 0 ? [440, 554, 659, 880] : [330, 294, 220]);
  modal.close();
  status();
  board.render();
}
$("resign").onclick = () =>
  confirmAction(
    "Resign game?",
    "Maia wins this game. A resignation counts toward the record.",
    "Resign",
    () => complete(1, "You resigned."),
  );
function play(move: Move) {
  const done = chess.move(move);
  notice = "";
  if (done.color === "b") latest = done.san;
  board.played(done);
  if (chess.isCheckmate()) {
    complete(
      done.color === "w" ? -1 : 1,
      "Checkmate in " + Math.ceil(chess.history().length / 2) + " moves.",
    );
    return;
  }
  if (chess.isDraw()) {
    complete(
      0,
      chess.isStalemate()
        ? "Stalemate."
        : chess.isThreefoldRepetition()
          ? "Threefold repetition."
          : chess.isInsufficientMaterial()
            ? "Insufficient material."
            : "Fifty-move rule.",
    );
    return;
  }
  tone(
    chess.inCheck()
      ? [700, 880]
      : done.captured
        ? [300, 160]
        : done.color === "w"
          ? [510]
          : [380],
  );
  if (done.color === "w") ask();
  else status();
}
function failure() {
  failed = true;
  busy = false;
  ready = false;
  request++;
  notice = "Maia could not load. Check your connection and retry.";
  status();
  board.render();
}
function initEngine() {
  worker?.terminate();
  failed = false;
  ready = false;
  worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
    type: "module",
  });
  worker.onerror = failure;
  worker.onmessage = ({ data: result }) => {
    if (result.error) {
      failure();
      return;
    }
    if (result.ready) {
      ready = true;
      status();
      return;
    }
    if (result.id !== request) return;
    const options: Option[] = result.options;
    const moves = chess.moves({ verbose: true });
    if (chess.turn() === "w") {
      busy = false;
      const hint = moves.find((m) => m.lan === options[0].uci)!;
      notice =
        "Maia suggests " + hint.san + " (" + hint.from + " → " + hint.to + ").";
      board.suggest(hint);
      status();
    } else {
      if (chess.history().length === 1) {
        choice = opening(
          data,
          options,
          skill + "/" + chess.history()[0],
          adaptive,
        );
        picked = choice.selected;
      } else picked = sample(options);
      const move = moves.find((m) => m.lan === picked)!;
      setTimeout(() => {
        if (result.id === request) {
          candidates = options;
          busy = false;
          play(move);
          if (modal.open && $("learn")) dashboard();
        }
      }, 420);
    }
  };
}
function ask() {
  if (failed) {
    failure();
    return;
  }
  busy = true;
  notice = ready ? "" : "Getting Maia ready for the first move…";
  status();
  board.render();
  worker.postMessage({
    id: ++request,
    fen: chess.fen(),
    legal: chess.moves({ verbose: true }).map((m) => m.lan),
    skill,
  });
}
$("hint").onclick = () => {
  if (!started) {
    void start();
    return;
  }
  if (failed) initEngine();
  ask();
};
$("help").onclick = () =>
  show(
    "How to play",
    `
<p>Play White against Maia-2, a neural network trained to predict human chess moves. Drag a piece or tap it, then choose a highlighted square. You can also tab to squares and press Enter.</p>
<h3>Pick a level</h3><p>Easy, Medium and Hard use Maia’s 1100, 1500 and 1900 skill inputs. These are human playing styles, not measured ratings for this bot.</p>
<h3>Learn as you play</h3><p>Hint highlights a likely human move. Inside the AI shows the probabilities and how your results shape Maia’s opening reply. Finish a game and try the same opening again.</p>
<p>New game discards an unfinished game. Resigning counts as a loss. Results stay in this browser.</p>
<p><a href="./MAIA-LICENSE.txt" target="_blank">Maia-2 license</a> · <a href="https://github.com/johnnys7n/neurochess#how-does-it-learn" target="_blank">Guide to learning</a></p>`,
  );
$("history").onclick = () => {
  const moves = chess.history();
  show(
    "Move history",
    moves.length
      ? "<table><tr><th>Move</th><th>White</th><th>Black</th></tr>" +
          moves
            .map((m, i) =>
              i % 2
                ? ""
                : "<tr><td>" +
                  (1 + i / 2) +
                  "</td><td>" +
                  m +
                  "</td><td>" +
                  (moves[i + 1] ?? "…") +
                  "</td></tr>",
            )
            .join("") +
          "</table>"
      : "<p>Your moves will appear here. Play White to begin.</p>",
  );
};
const percent = (p: number) => (p * 100).toFixed(1) + "%";
function bars(options: Option[], selected: string) {
  return options
    .map(
      (m) =>
        '<div class="bar"><span>' +
        m.uci +
        (m.uci === selected ? " ◀" : "") +
        '</span><i><b style="width:' +
        percent(m.p) +
        '"></b></i>' +
        percent(m.p) +
        "</div>",
    )
    .join("");
}
function dashboard() {
  const last = data.games.at(-1),
    recent = data.games.slice(-20);
  show(
    "Inside the AI",
    `
 <div class="seg"><button id="learn" aria-pressed="${adaptive}">Adaptive</button><button id="fixed" aria-pressed="${!adaptive}">Frozen</button></div>
 <p>${adaptive ? "A small policy learns which opening reply works against you." : "Maia uses the same three opening candidates without adaptation or exploration."} The Maia-2 neural network stays fixed.</p>
 <h3>Maia’s latest prediction</h3>
 ${latest && !busy ? bars(candidates.slice(0, 5), picked) + "<p>Top human move probabilities. Maia chose " + picked + ".</p>" : "<p>Play your first move to see Maia’s predictions.</p>"}
 <h3>Opening policy</h3>
 ${choice ? bars(choice.probs, choice.selected) : ""}
 <p>${adaptive ? Math.round((1 - explore) * 100) + "% policy sampling · " + Math.round(explore * 100) + "% uniform exploration." : "100% frozen policy."} ${choice ? "This game used " + (choice.explored ? "exploration." : "policy sampling.") : "Maia chooses from its three most likely replies."}</p>
 <h3>Your record</h3><p>${counts()}</p>
 ${
   last
     ? `<h3>AI rewards · last ${recent.length}</h3>
 <div class="plot">${recent.map((g) => '<span title="' + g.reward + '" class="' + (g.reward === 1 ? "win" : g.reward === 0 ? "draw" : "loss") + '"></span>').join("")}</div>
 <p>Maia win +1 · Draw 0 · Your win −1</p>
 <h3>Last game · ${last.adaptive ? "Policy update" : "Frozen"}</h3>
 <p>After ${last.line.split(" ")[0]}, Maia played ${last.choice.selected}. Reward ${last.reward}.</p>
 <table><tr><th>Reply</th><th>Before</th><th>After</th></tr>${last.after.map((m, i) => "<tr><td>" + m.uci + "</td><td>" + percent(last.choice.probs[i].p) + "</td><td>" + percent(m.p) + "</td></tr>").join("")}</table>`
     : ""
 }
 <p>${stored ? "Only this browser remembers your games." : "Browser storage unavailable. Learning lasts for this session."}</p>
 <a href="https://github.com/johnnys7n/neurochess#how-does-it-learn" target="_blank" rel="noopener">How does it learn? ↗</a>
 <button class="action" id="forget">Reset training and record</button>`,
  );
  $("learn").onclick = () => {
    if (!adaptive) switchGame(() => (adaptive = true));
  };
  $("fixed").onclick = () => {
    if (adaptive) switchGame(() => (adaptive = false));
  };
  $("forget").onclick = () =>
    confirmAction(
      "Reset training?",
      "Clear all games and opening preferences in this browser, including this game.",
      "Reset",
      () => {
        data = empty();
        persist();
        reset();
      },
    );
}
$("inside").onclick = dashboard;
async function start() {
  failed = false;
  status();
  board.render();
  try {
    const url = new URL(pythonModule, document.baseURI).href;
    const { loadMicroPython } = await import(/* @vite-ignore */ url);
    const runtime = await loadMicroPython({
      url: new URL(pythonWasm, document.baseURI).href,
    });
    bindPolicy(runtime, learnerSource, adapterSource);
  } catch (error) {
    console.error(error);
    failed = true;
    notice = "The Python learner could not load. Please retry.";
    status();
    return;
  }
  try {
    data = await load();
  } catch {
    stored = false;
  }
  started = true;
  reset();
  initEngine();
}
void start();
