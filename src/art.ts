// Pixel silhouettes. Each pair gives the occupied column range on one scanline.
const sprites: Record<string, string[]> = {
  p: [
    "",
    "",
    "",
    "6-9",
    "5-10",
    "5-10",
    "5-10",
    "6-9",
    "6-9",
    "6-9",
    "5-10",
    "4-11",
    "5-10",
    "3-12",
    "3-12",
    "",
  ],
  n: [
    "",
    "5-6",
    "5-7 9-10",
    "4-11",
    "4-12",
    "3-12",
    "2-13",
    "1-13",
    "1-6 8-13",
    "2-4 7-13",
    "6-12",
    "5-12",
    "4-12",
    "3-13",
    "3-13",
    "",
  ],
  b: [
    "",
    "7-8",
    "7-8",
    "6-9",
    "5-10",
    "4-8 10-11",
    "4-7 9-11",
    "4-11",
    "5-10",
    "6-9",
    "5-10",
    "6-9",
    "4-11",
    "3-12",
    "2-13",
    "",
  ],
  r: [
    "",
    "",
    "2-4 7-8 11-13",
    "2-4 7-8 11-13",
    "2-13",
    "2-13",
    "3-12",
    "4-11",
    "5-10",
    "5-10",
    "5-10",
    "4-11",
    "4-11",
    "3-12",
    "2-13",
    "",
  ],
  k: [
    "",
    "7-8",
    "5-10",
    "7-8",
    "7-8",
    "3-5 7-8 10-12",
    "2-13",
    "2-13",
    "3-12",
    "4-11",
    "5-10",
    "4-11",
    "5-10",
    "3-12",
    "2-13",
    "",
  ],
  q: [
    "",
    "",
    "7-8",
    "2-3 7-8 12-13",
    "2-3 6-9 12-13",
    "2-4 6-9 11-13",
    "3-4 6-9 11-12",
    "3-12",
    "3-12",
    "4-11",
    "4-11",
    "5-10",
    "4-11",
    "3-12",
    "2-13",
    "",
  ],
};

function piece(kind: string, white: boolean) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 18;
  const ctx = tile.getContext("2d")!;
  const [edge, shadow, base, light] = white
    ? ["#201633", "#ce996c", "#ffe1a4", "#fff8da"]
    : ["#100d21", "#272044", "#493966", "#9673bd"];
  const mask = sprites[kind].map((row) =>
    Array.from(
      { length: 16 },
      (_, x) =>
        row !== "" &&
        row.split(" ").some((range) => {
          const [l, r] = range.split("-").map(Number);
          return x >= l && x <= r;
        }),
    ),
  );
  function paint(x: number, y: number, c: string, w = 1) {
    ctx.fillStyle = c;
    ctx.fillRect(x + 1, y + 1, w, 1);
  }
  mask.forEach((row, y) =>
    row.forEach((on, x) => {
      if (!on) return;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          if (!mask[y + j]?.[x + i] && (!i || !j)) paint(x + i, y + j, edge);
    }),
  );
  mask.forEach((row, y) =>
    row.forEach((on, x) => {
      if (!on) return;
      const top = !mask[y - 1]?.[x];
      const bottom = !mask[y + 1]?.[x];
      let color =
        top || !row[x - 1]
          ? light
          : !row[x + 1] || bottom
            ? shadow
            : !row[x + 2]
              ? shadow
              : base;
      if (y === 14) color = x === 2 || x === 3 ? base : shadow;
      if (y === 13) color = x < 6 ? light : base;
      if (y === 12 && kind !== "n") color = edge;
      if (
        (kind === "r" && y === 6) ||
        (kind === "q" && y === 9) ||
        (kind === "k" && y === 10) ||
        (kind === "p" && y === 7 && x > 6)
      )
        color = shadow;
      paint(x, y, color);
    }),
  );
  if (kind === "n") {
    paint(5, 5, edge, 2);
    paint(5, 6, edge);
    paint(2, 7, shadow);
    paint(9, 4, shadow, 2);
    paint(10, 5, shadow, 2);
    for (let i = 0; i < 4; i++) paint(10 - i, 8 + i, light);
  }
  if (kind === "b") {
    paint(9, 4, edge);
    paint(8, 5, edge);
    paint(7, 6, edge);
  }
  if (kind === "k") {
    paint(7, 6, edge, 2);
    paint(7, 7, shadow, 2);
  }
  if (kind === "q") paint(7, 8, white ? "#cb713a" : "#e3a1ff", 2);
  return tile;
}
export const pieces = Object.fromEntries(
  ["w", "b"].flatMap((c) =>
    Object.keys(sprites).map((k) => [c + k, piece(k, c === "w")]),
  ),
);

export function landscape(canvas: HTMLCanvasElement) {
  // Seed the terrain so the valley doesn't jump when the viewport changes.
  let seed = 71;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const w = (canvas.width = Math.max(220, Math.round(innerWidth / 2.6))),
    h = (canvas.height = Math.max(235, Math.round(innerHeight / 2.6)));
  const ctx = canvas.getContext("2d")!;
  function rect(
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
  ) {
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.floor(x),
      Math.floor(y),
      Math.ceil(width),
      Math.ceil(height),
    );
  }
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  for (const [i, c] of [
    "#0c0b25",
    "#1a1646",
    "#382067",
    "#673584",
    "#a4498a",
    "#f2868e",
    "#663981",
    "#221d56",
    "#0b0b24",
  ].entries())
    sky.addColorStop(i / 8, c);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 280; i++) {
    const x = rand() * w,
      y = rand() * h * 0.48;
    rect(x, y, 1, 1, rand() < 0.75 ? "#d3cbff77" : "#fff2d4");
    if (rand() < 0.065) {
      rect(x - 1, y, 3, 1, "#ffe9feaa");
      rect(x, y - 1, 1, 3, "#ffe9feaa");
    }
  }
  const sunX = Math.round(w * 0.089),
    sunY = Math.round(h * 0.43),
    radius = Math.round(Math.min(h * 0.078, w * 0.048));
  const glow = ctx.createRadialGradient(
    sunX,
    sunY,
    0,
    sunX,
    sunY,
    radius * 2.5,
  );
  glow.addColorStop(0, "#ffb177aa");
  glow.addColorStop(1, "#ff786500");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  for (let y = -radius; y <= radius; y++) {
    if (y > radius * 0.4 && y % 5 === 0) continue;
    const dx = Math.round(Math.sqrt(radius * radius - y * y));
    rect(
      sunX - dx,
      sunY + y,
      dx * 2,
      1,
      y < 0 ? "#fff4bd" : y < radius / 2 ? "#ffd498" : "#ffad8c",
    );
  }
  for (let i = 0; i < 42; i++) {
    const x = rand() * w,
      y = (0.22 + rand() * 0.32) * h,
      l = rand() * w * 0.12;
    for (let j = 0; j < 6; j++)
      rect(
        x + rand() * l,
        y + rand() * 4,
        rand() * l + 4,
        1 + rand() * 1.3,
        j < 2 ? "#ff9ac555" : "#ffb2c531",
      );
  }
  const shore = Math.floor(h * 0.704);
  for (let layer = 0; layer < 3; layer++) {
    const colors = [
      ["#89418a", "#bd5999"],
      ["#502e78", "#8f468d"],
      ["#30235c", "#523375"],
    ][layer];
    let slope = 0;
    for (let x = 0; x < w; x++) {
      slope = slope * 0.85 + (rand() - 0.5) * 2.6;
      const t = x / w;
      const y =
        h *
          (0.53 +
            layer * 0.065 -
            0.04 * Math.cos(19 * t + layer * 2) -
            0.05 * Math.cos(33 * t + layer * 3) -
            0.026 * Math.sin(60 * t + layer) +
            0.06 * Math.sin(t * 3)) +
        slope;
      rect(x, y, 1, shore - y, colors[0]);
      if (Math.sin(19 * t + layer * 2) > 0.1)
        rect(x, y, 1, 1 + rand() * 3, colors[1]);
    }
  }
  rect(0, shore, w, h - shore, "#452d74");
  for (let i = 0; i < w * 2; i++) {
    const x = rand() * w,
      y = shore + rand() * h * 0.25;
    rect(
      x,
      y,
      1 + rand() * 12,
      1,
      Math.abs(x - sunX) < rand() * 28
        ? "#ec81ab"
        : rand() < 0.5
          ? "#694289"
          : "#342966",
    );
  }
  function pine(x: number, y: number, size: number, color: string) {
    rect(x - 1, y - size, 2, size, color);
    for (let a = 0; a < size * 0.9; a++) {
      const width = Math.floor(
        a * 0.17 * (1 - (((a / size) * 5) % 1) * 0.52) + rand() * 1.4,
      );
      rect(x - width, y - size + a, width * 2 + 1, 1, color);
    }
  }
  for (let i = 0; i < 3; i++) {
    const color = ["#261c51", "#191538", "#0c0b23"][i];
    for (let x = 0; x < w; x++) {
      const y =
        h *
        (0.74 +
          i * 0.118 +
          0.047 * Math.sin((17 * x) / w + i) -
          0.15 * Math.pow(Math.abs((2 * x) / w - 1), 7));
      rect(x, y, 1, h - y, color);
      if (rand() < 0.29) pine(x, y + 3, h * (0.025 + rand() * 0.095), color);
    }
  }
  for (const [x, y, s] of [
    [0.014, 0.94, 0.31],
    [0.056, 0.96, 0.22],
    [0.939, 0.99, 0.3],
    [0.986, 0.94, 0.44],
    [0.9, 1, 0.2],
  ])
    pine(w * x, h * y, h * s, "#0c0b23");
}
