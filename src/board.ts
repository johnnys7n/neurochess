import { Chess, type Square, type Move } from "chess.js";
import { pieces } from "./art.ts";

const files = "abcdefgh";
const name = (i: number) => (files[i % 8] + (8 - Math.floor(i / 8))) as Square;
const index = (s: string) => files.indexOf(s[0]) + (8 - Number(s[1])) * 8;
const coords = (s: string) => [
  (index(s) % 8) * 144,
  Math.floor(index(s) / 8) * 144,
];
const names: Record<string, string> = {
  p: "pawn",
  k: "king",
  b: "bishop",
  r: "rook",
  q: "queen",
  n: "knight",
};
export function makeBoard(
  chess: Chess,
  canPlay: () => boolean,
  choose: (moves: Move[]) => void,
) {
  const el = document.querySelector<HTMLElement>("#squares")!;
  const ctx = document
    .querySelector<HTMLCanvasElement>("#board")!
    .getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  let selected: Square | undefined,
    targets: Move[] = [],
    last: Move | undefined,
    hint: Move | undefined;
  let down:
    | { id: number; from: Square; x: number; y: number; toggle: boolean }
    | undefined;
  let drag: { x: number; y: number } | undefined;
  for (const [id, text] of [
    ["files", files],
    ["ranks", "87654321"],
  ]) {
    document.getElementById(id)!.innerHTML = [...text]
      .map((t) => "<span>" + t + "</span>")
      .join("");
  }
  const cells = Array.from({ length: 64 }, (_, i) => {
    const b = document.createElement("button");
    el.append(b);
    b.addEventListener("click", (e) => {
      if (!e.detail && canPlay()) select(name(i));
    });
    return b;
  });
  function render() {
    const check = chess.inCheck(),
      playable = canPlay();
    cells.forEach((b, i) => {
      const s = name(i),
        piece = chess.get(s),
        [x, y] = coords(s);
      const target = targets.some((m) => m.to === s);
      if (!drag) {
        b.setAttribute(
          "aria-label",
          s +
            (piece
              ? " " +
                (piece.color === "w" ? "white " : "black ") +
                names[piece.type]
              : "") +
            (target ? " legal destination" : ""),
        );
        b.classList.toggle(
          "active",
          playable && (target || piece?.color === "w"),
        );
      }
      ctx.fillStyle = ((i % 8) + Math.floor(i / 8)) % 2 ? "#7770a6" : "#e1d9ee";
      if (last?.to === s || last?.from === s)
        ctx.fillStyle = last.to === s ? "#67ccba" : "#95e5cd";
      if (hint?.from === s || hint?.to === s)
        ctx.fillStyle = hint.to === s ? "#f6b454" : "#ffdc82";
      if (selected === s) ctx.fillStyle = "#64ecd5";
      if (check && piece?.type === "k" && chess.turn() === piece.color)
        ctx.fillStyle = "#ff849d";
      ctx.fillRect(x, y, 144, 144);
      if (piece && !(drag && selected === s))
        ctx.drawImage(pieces[piece.color + piece.type], x + 9, y + 9, 126, 126);
      if (target) {
        if (piece) {
          ctx.strokeStyle = "#4af3c6";
          ctx.lineWidth = 10;
          ctx.strokeRect(x + 5, y + 5, 134, 134);
        } else {
          ctx.fillStyle = "#143a50a8";
          ctx.fillRect(x + 56, y + 56, 32, 32);
        }
      }
    });
    if (drag && selected) {
      const p = chess.get(selected);
      if (p)
        ctx.drawImage(
          pieces[p.color + p.type],
          drag.x - 72,
          drag.y - 72,
          144,
          144,
        );
    }
  }
  function clear() {
    selected = undefined;
    targets = [];
    drag = down = undefined;
    hint = undefined;
  }
  function select(s: Square) {
    const moves = targets.filter((m) => m.to === s);
    if (moves.length) {
      clear();
      choose(moves);
      return;
    }
    if (selected === s || chess.get(s)?.color !== "w") clear();
    else {
      selected = s;
      targets = chess.moves({ square: s, verbose: true });
      hint = undefined;
    }
    render();
  }
  function point(e: PointerEvent) {
    const r = el.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * 1152,
      y = ((e.clientY - r.top) / r.height) * 1152;
    return {
      x,
      y,
      s:
        x >= 0 && y >= 0 && x < 1152 && y < 1152
          ? name(Math.floor(y / 144) * 8 + Math.floor(x / 144))
          : undefined,
    };
  }
  el.onpointerdown = (e) => {
    if (!canPlay() || down || e.button !== 0) return;
    const { x, y, s } = point(e);
    if (!s) return;
    if (chess.get(s)?.color !== "w") {
      select(s);
      return;
    }
    el.setPointerCapture(e.pointerId);
    const toggle = selected === s;
    if (!toggle) select(s);
    down = { id: e.pointerId, from: s, x, y, toggle };
  };
  el.onpointermove = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const p = point(e);
    if (drag || Math.hypot(p.x - down.x, p.y - down.y) > 12) {
      drag = p;
      render();
    }
  };
  el.onpointerup = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const { from, toggle } = down,
      { s } = point(e),
      moved = !!drag;
    down = drag = undefined;
    if (s && s !== from) select(s);
    else {
      if (!s || (toggle && !moved)) clear();
      render();
    }
  };
  el.onlostpointercapture = () => {
    if (down) {
      clear();
      render();
    }
  };
  return {
    render,
    played(m?: Move) {
      clear();
      last = m;
      render();
    },
    suggest(m: Move) {
      clear();
      hint = m;
      render();
    },
  };
}
