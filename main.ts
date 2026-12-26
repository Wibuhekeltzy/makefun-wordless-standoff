// 1 Vacuum, 1 Sock, 1 Lint Tumbleweed
// A wordless western standoff on a living-room rug, drawn from scratch:
// exactly one round robot vacuum, one upright stubborn sock, one lint
// tumbleweed between them, three dust puffs, and two long shadows that
// meet in the middle. No text anywhere in the picture.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const SS = 2; // supersample, then box-downsample for clean edges
const CW = W * SS;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

class Canvas {
  px = new Uint8ClampedArray(CW * CW * 3);
  set(x: number, y: number, c: RGB, a = 1) {
    if (x < 0 || y < 0 || x >= CW || y >= CW) return;
    const i = (y * CW + x) * 3;
    this.px[i] = this.px[i] * (1 - a) + c[0] * a;
    this.px[i + 1] = this.px[i + 1] * (1 - a) + c[1] * a;
    this.px[i + 2] = this.px[i + 2] * (1 - a) + c[2] * a;
  }
  rect(x: number, y: number, w: number, h: number, c: RGB, a = 1) {
    const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
    const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, c, a);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, rot = 0) {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const ext = Math.max(rx, ry) + 2;
    const x0 = Math.floor((cx - ext) * SS), x1 = Math.ceil((cx + ext) * SS);
    const y0 = Math.floor((cy - ext) * SS), y1 = Math.ceil((cy + ext) * SS);
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx / SS - cx, dy = yy / SS - cy;
        const u = (dx * cos + dy * sin) / rx;
        const v = (-dx * sin + dy * cos) / ry;
        if (u * u + v * v <= 1) this.set(xx, yy, c, a);
      }
    }
  }
  ring(cx: number, cy: number, rx: number, ry: number, thick: number, c: RGB, a = 1, rot = 0) {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const ext = Math.max(rx, ry) + thick + 2;
    const x0 = Math.floor((cx - ext) * SS), x1 = Math.ceil((cx + ext) * SS);
    const y0 = Math.floor((cy - ext) * SS), y1 = Math.ceil((cy + ext) * SS);
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx / SS - cx, dy = yy / SS - cy;
        const u = (dx * cos + dy * sin) / rx;
        const v = (-dx * sin + dy * cos) / ry;
        const d = Math.sqrt(u * u + v * v);
        if (Math.abs(d - 1) * Math.min(rx, ry) <= thick / 2) this.set(xx, yy, c, a);
      }
    }
  }
  poly(pts: [number, number][], c: RGB, a = 1) {
    const ys = pts.map((p) => p[1]);
    const y0 = Math.floor(Math.min(...ys) * SS), y1 = Math.ceil(Math.max(...ys) * SS);
    for (let yy = y0; yy <= y1; yy++) {
      const y = yy / SS;
      const nodes: number[] = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > y !== yj > y) nodes.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
      }
      nodes.sort((p, q) => p - q);
      for (let n = 0; n + 1 < nodes.length; n += 2) {
        const xa = Math.round(nodes[n] * SS), xb = Math.round(nodes[n + 1] * SS);
        for (let xx = xa; xx <= xb; xx++) this.set(xx, yy, c, a);
      }
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1) {
    const ext = w / 2 + 2;
    const xa = Math.floor((Math.min(x1, x2) - ext) * SS);
    const xb = Math.ceil((Math.max(x1, x2) + ext) * SS);
    const ya = Math.floor((Math.min(y1, y2) - ext) * SS);
    const yb = Math.ceil((Math.max(y1, y2) + ext) * SS);
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    for (let yy = ya; yy <= yb; yy++) {
      for (let xx = xa; xx <= xb; xx++) {
        const px = xx / SS, py = yy / SS;
        let t = ((px - x1) * dx + (py - y1) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        const ex = px - (x1 + t * dx), ey = py - (y1 + t * dy);
        if (ex * ex + ey * ey <= (w / 2) * (w / 2)) this.set(xx, yy, c, a);
      }
    }
  }
  // Smooth closed blob through points (Catmull-Rom -> polygon).
  blob(pts: [number, number][], c: RGB, a = 1) {
    const out: [number, number][] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i];
      const p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (let s = 0; s < 10; s++) {
        const t = s / 10, t2 = t * t, t3 = t2 * t;
        out.push([
          0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
        ]);
      }
    }
    this.poly(out, c, a);
  }
}

const cv = new Canvas();
const C = {
  wallTop: rgb("#f7d9a8"), wallLow: rgb("#eebd7f"),
  floor: rgb("#a96a3b"), floorDark: rgb("#8a5228"), plank: rgb("#7c471f"),
  rug: rgb("#a83226"), rugDark: rgb("#7e2118"), rugCream: rgb("#f2d8a7"),
  rugTeal: rgb("#1f6f6b"), ink: rgb("#2b1a12"),
  vacBody: rgb("#26343f"), vacTop: rgb("#3d5566"), vacTrim: rgb("#16222b"),
  amber: rgb("#ffb52e"), hat: rgb("#8a5a2b"), hatDark: rgb("#6b421c"),
  sock: rgb("#f4ead2"), sockShade: rgb("#ddc9a3"), sockRed: rgb("#c33b2e"),
  sockTeal: rgb("#1f6f6b"), dust: rgb("#e8cf9f"), sun: rgb("#ffcf5c"),
  sofa: rgb("#20555a"), sofaDark: rgb("#173f43"), leaf: rgb("#2e7d4f"),
  shadow: rgb("#5c2e14"),
};

// --- room: warm wall, high-noon sun through a round window ---
for (let y = 0; y < 560; y += 4) {
  const t = y / 560;
  const c: RGB = [
    C.wallTop[0] + (C.wallLow[0] - C.wallTop[0]) * t,
    C.wallTop[1] + (C.wallLow[1] - C.wallTop[1]) * t,
    C.wallTop[2] + (C.wallLow[2] - C.wallTop[2]) * t,
  ];
  cv.rect(0, y, W, 4, c);
}
cv.ellipse(512, 215, 150, 150, C.sun); // the noon sun, dead centre
cv.ring(512, 215, 150, 150, 16, C.hatDark);
cv.line(512, 65, 512, 365, 12, C.hatDark);
cv.line(362, 215, 662, 215, 12, C.hatDark);
cv.poly([[400, 330], [624, 330], [790, 900], [234, 900]], rgb("#ffe9b0"), 0.35); // light shaft
// picture frame with a cactus (living-room cue, no words)
cv.rect(96, 120, 150, 190, C.hatDark);
cv.rect(112, 136, 118, 158, rgb("#f9e7bd"));
cv.ellipse(171, 225, 20, 52, C.leaf);
cv.ellipse(140, 205, 13, 30, C.leaf);
cv.ellipse(202, 195, 13, 34, C.leaf);
cv.rect(778, 120, 150, 190, C.hatDark);
cv.rect(794, 136, 118, 158, rgb("#f9e7bd"));
cv.ellipse(853, 215, 42, 42, C.sun);
cv.poly([[800, 294], [853, 235], [906, 294]], C.rugTeal);
// baseboard + floorboards in perspective
cv.rect(0, 540, W, 26, rgb("#8a5a2b"));
cv.rect(0, 566, W, W - 566, C.floor);
for (let i = 0; i < 9; i++) {
  const y = 600 + i * 52 + i * i * 3;
  cv.line(0, y, W, y, 5, C.plank, 0.7);
}
for (let i = -6; i <= 6; i++) {
  cv.line(512 + i * 60, 566, 512 + i * 190, W, 5, C.plank, 0.55);
}
// living-room frame: a floor lamp left, a potted plant right
cv.line(84, 470, 84, 760, 12, C.hatDark);
cv.poly([[34, 470], [134, 470], [112, 386], [56, 386]], rgb("#f2c14e"));
cv.ellipse(84, 768, 52, 14, C.hatDark);
cv.poly([[896, 668], [984, 668], [966, 772], [914, 772]], C.rug);
cv.rect(888, 640, 104, 34, C.rugDark);
for (let i = 0; i < 5; i++) {
  const a = -Math.PI / 2 + (i - 2) * 0.42;
  cv.line(940, 642, 940 + Math.cos(a) * 118, 642 + Math.sin(a) * 150, 15, C.leaf);
  cv.ellipse(940 + Math.cos(a) * 124, 642 + Math.sin(a) * 156, 17, 30, C.leaf, 1, a + Math.PI / 2);
}

// --- the rug: a duelling ground ---
cv.ellipse(512, 790, 470, 205, C.rugDark);
cv.ellipse(512, 782, 452, 194, C.rug);
cv.ring(512, 782, 408, 168, 10, C.rugCream, 0.9);
cv.ring(512, 782, 352, 140, 7, C.rugTeal, 0.9);
for (let i = 0; i < 12; i++) { // diamond border, countable and calm
  const a = (i / 12) * Math.PI * 2;
  const x = 512 + Math.cos(a) * 380, y = 782 + Math.sin(a) * 154;
  cv.poly([[x, y - 16], [x + 13, y], [x, y + 16], [x - 13, y]], C.rugCream, 0.85);
}
for (let i = 0; i < 26; i++) { // front fringe, rooted in the rug edge
  const x = 92 + i * 34;
  const edgeY = 782 + 194 * Math.sqrt(Math.max(0, 1 - ((x - 512) / 452) ** 2));
  cv.line(x, edgeY - 6, x - 6, edgeY + 30, 6, C.rugCream, 0.9);
}

// --- long noon shadows meeting in the middle ---
cv.poly([[250, 742], [470, 742], [540, 860], [300, 868]], C.shadow, 0.22);
cv.poly([[690, 742], [790, 742], [500, 862], [430, 850]], C.shadow, 0.22);

// --- ONE robot vacuum, left, hat low, brush hand hovering ---
const vx = 322, vy = 668;
cv.ellipse(vx, vy + 88, 178, 42, C.shadow, 0.45); // contact shadow
cv.ellipse(vx, vy + 34, 172, 86, C.vacTrim); // bumper skirt
cv.ellipse(vx, vy, 172, 92, C.vacBody); // round body
cv.ellipse(vx, vy - 26, 138, 66, C.vacTop); // top plate
cv.ring(vx, vy - 26, 138, 66, 6, C.amber, 0.85);
cv.ellipse(vx - 62, vy - 58, 40, 26, C.vacTrim); // lidar turret
cv.ellipse(vx - 62, vy - 66, 30, 16, C.vacTop);
cv.ellipse(vx - 62, vy - 66, 11, 8, C.amber); // turret eye
// narrowed sensor eye glaring right, under a furrowed brow line
cv.ellipse(vx + 92, vy - 6, 34, 20, rgb("#10181f"));
cv.ellipse(vx + 104, vy - 6, 13, 13, C.amber);
cv.ellipse(vx + 108, vy - 10, 4, 4, rgb("#fff6dd"));
cv.line(vx + 58, vy - 34, vx + 126, vy - 22, 11, C.ink);
// cowboy hat, tilted low over the glare
cv.ellipse(vx + 6, vy - 96, 118, 30, C.hat, 1, -0.1);
cv.blob(
  [[vx - 58, vy - 100], [vx - 44, vy - 152], [vx + 8, vy - 166],
   [vx + 58, vy - 150], [vx + 72, vy - 98], [vx + 6, vy - 86]],
  C.hat,
);
cv.poly([[vx - 52, vy - 112], [vx + 68, vy - 106], [vx + 72, vy - 94], [vx - 48, vy - 98]], C.hatDark);
// side brush: five bristle fingers fanned like a gunslinger's hand
for (let i = 0; i < 5; i++) {
  const a = -0.5 + i * 0.34;
  cv.line(vx + 150, vy + 52, vx + 150 + Math.cos(a) * 74, vy + 52 + Math.sin(a) * 74, 9, C.amber);
}
cv.ellipse(vx + 150, vy + 52, 17, 17, C.vacTrim);
// one sweat drop: even the vacuum is nervous
cv.blob([[vx - 150, vy - 88], [vx - 136, vy - 58], [vx - 150, vy - 44], [vx - 164, vy - 58]], rgb("#7fc7d9"));

// --- ONE stubborn sock, right, standing its ground ---
const sx = 716;
cv.ellipse(sx + 6, 762, 128, 30, C.shadow, 0.45);
const sockShape: [number, number][] = [
  [sx - 52, 428], [sx + 58, 420], [sx + 64, 560], [sx + 72, 640],
  [sx + 104, 700], [sx + 78, 750], [sx - 70, 754], [sx - 158, 738],
  [sx - 172, 696], [sx - 140, 664], [sx - 58, 648], [sx - 50, 560],
];
cv.blob(sockShape, C.sock);
cv.blob(
  [[sx + 20, 428], [sx + 58, 420], [sx + 64, 560], [sx + 72, 640],
   [sx + 104, 700], [sx + 78, 750], [sx + 6, 752], [sx + 16, 600]],
  C.sockShade, 0.75,
);
// dashed stitch line down the front: this sock was mended, and stayed
for (let i = 0; i < 6; i++) {
  cv.line(sx + 34, 500 + i * 34, sx + 34, 518 + i * 34, 6, C.sockTeal, 0.7);
}
// cuff stripes
cv.poly([[sx - 54, 428], [sx + 60, 420], [sx + 61, 452], [sx - 53, 460]], C.sockRed);
cv.poly([[sx - 53, 464], [sx + 61, 456], [sx + 62, 480], [sx - 52, 488]], C.sockTeal);
// toe cap pointing at the vacuum, heel spur behind
cv.blob([[sx - 172, 696], [sx - 140, 664], [sx - 96, 660], [sx - 88, 754], [sx - 158, 738]], C.sockRed);
cv.line(sx + 96, 714, sx + 132, 734, 9, C.hatDark);
cv.ellipse(sx + 138, 738, 12, 12, C.amber);
// one button eye, furrowed stitch brow, flat stubborn mouth
cv.ellipse(sx - 22, 540, 15, 15, C.ink);
cv.ellipse(sx - 27, 535, 5, 5, rgb("#ffffff"));
cv.line(sx - 48, 508, sx + 2, 522, 10, C.ink);
cv.line(sx - 44, 592, sx + 6, 592, 9, C.ink);
// twig arms: one on hip, one hovering by a lint-ball holster
cv.line(sx + 58, 560, sx + 128, 612, 13, C.hatDark);
cv.line(sx + 128, 612, sx + 84, 664, 13, C.hatDark);
cv.line(sx - 48, 566, sx - 118, 622, 13, C.hatDark);
for (let i = 0; i < 4; i++) {
  cv.line(sx - 118, 622, sx - 118 - 20 + i * 13, 622 + 30, 7, C.hatDark);
}
cv.ellipse(sx - 82, 692, 19, 19, C.dust); // holstered lint ball
cv.ring(sx - 82, 692, 19, 19, 5, C.hatDark, 0.8);
// trembling ticks beside the cuff: brave, but shaking
for (let i = 0; i < 3; i++) {
  cv.line(sx + 84 + i * 24, 452 + i * 6, sx + 96 + i * 24, 486 + i * 6, 7, C.ink, 0.4 - i * 0.1);
}

// --- between them: 1 lint tumbleweed, 3 dust puffs ---
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI * 2;
  cv.ring(512 + Math.cos(a) * 16, 806 + Math.sin(a) * 12, 30, 24, 4, C.dust, 0.9, a);
}
cv.ellipse(512, 806, 34, 27, C.dust, 0.55);
// one spark where the two glares cross
cv.poly([[512, 566], [522, 594], [550, 604], [522, 614], [512, 642], [502, 614], [474, 604], [502, 594]], C.amber, 0.9);
for (const [x, y, r] of [[448, 778, 24], [566, 762, 19], [512, 716, 14]] as const) {
  cv.ellipse(x, y, r, r * 0.5, C.dust, 0.5);
  cv.ellipse(x - r * 0.6, y + 4, r * 0.6, r * 0.34, C.dust, 0.4);
  cv.ellipse(x + r * 0.6, y + 4, r * 0.6, r * 0.34, C.dust, 0.4);
}
// scuffed duelling line scratched into the rug
for (let i = 0; i < 7; i++) {
  cv.line(430 + i * 26, 884, 448 + i * 26, 872, 6, C.rugCream, 0.65);
}

// --- downsample + PNG encode (stdlib only) ---
const raw = Buffer.alloc(W * (W * 3 + 1));
for (let y = 0; y < W; y++) {
  raw[y * (W * 3 + 1)] = 0;
  for (let x = 0; x < W; x++) {
    const o = y * (W * 3 + 1) + 1 + x * 3;
    for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      for (let dy = 0; dy < SS; dy++)
        for (let dx = 0; dx < SS; dx++)
          sum += cv.px[((y * SS + dy) * CW + x * SS + dx) * 3 + ch];
      raw[o + ch] = Math.round(sum / (SS * SS));
    }
  }
}
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf: Buffer) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(W, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // truecolour
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const out = process.env.ENTRY_OUT
  ?? join(process.env.MAKEFUN_OUTPUT_DIR ?? "/output", "entry.png");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
chmodSync(out, 0o644);
console.log(`entry.png ${W}x${W} ${png.length} bytes: 1 vacuum, 1 sock, 1 lint tumbleweed, 3 dust puffs, 0 words`);
