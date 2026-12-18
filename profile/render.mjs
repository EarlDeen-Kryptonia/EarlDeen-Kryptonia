// Draws every card twice (light and dark) into profile/cards/ and writes README.md.
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import subsetFont from "subset-font";
import * as si from "simple-icons";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const cfg = JSON.parse(await readFile(join(here, "config.json"), "utf8"));
const dataPath = join(here, "data/github.json");
const gh = existsSync(dataPath) ? JSON.parse(await readFile(dataPath, "utf8")) : null;
const SAMPLE = !gh;

const fontDir = join(root, "node_modules/@fontsource/jetbrains-mono/files");
const fontReg = await readFile(join(fontDir, "jetbrains-mono-latin-400-normal.woff"));
const fontBold = await readFile(join(fontDir, "jetbrains-mono-latin-700-normal.woff"));

const DUR = 13; // seconds per loop

// ---------- themes ----------
const THEMES = {
  light: {
    bg: "#FBF3EC", border: "#EAD3CC", text: "#1E0B0C", sub: "#7A5E5A", surf: "#F6E9E0",
    lv: ["#F1E2DD", "#F7C6BF", "#F08A80", "#E1141A", "#9A0B10"], dark: false
  },
  dark: {
    bg: "#140A0B", border: "#2E1A1C", text: "#FBF3EC", sub: "#A98F8B", surf: "#1B0E0F",
    lv: ["#24100F", "#5A0D12", "#9A1218", "#E1141A", "#FF5A5E"], dark: true
  }
};

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const fx = (n) => +n.toFixed(2);
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (a) => "#" + a.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const lerp = (a, b, f) => { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A.map((v, i) => v + (B[i] - v) * f)); };
const lum = (h) => { const [r, g, b] = hex2rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const num = (n) => Number(n).toLocaleString("en-US");

function T(x, y, s, o = {}) {
  const { size = 16, fill, bold, anchor, delay, cls = "", extra = "" } = o;
  const c = [delay !== undefined ? "f" : "", cls].filter(Boolean).join(" ");
  return `<text x="${fx(x)}" y="${fx(y)}" font-size="${size}"${fill ? ` fill="${fill}"` : ""}${bold ? ' font-weight="700"' : ""}${anchor ? ` text-anchor="${anchor}"` : ""}${c ? ` class="${c}"` : ""}${delay !== undefined ? ` style="--d:${fx(delay)}s"` : ""}${extra}>${esc(s)}</text>`;
}
// static squares drawn as one rounded path (stroke trick gives round corners)
function squares(cells, s, color) {
  if (!cells.length) return "";
  const k = 0.8, w = fx(s - 2 * k);
  const d = cells.map(([x, y]) => `M${fx(x + k)} ${fx(y + k)}h${w}v${w}h-${w}z`).join("");
  return `<path fill="${color}" stroke="${color}" stroke-width="${2 * k}" stroke-linejoin="round" d="${d}"/>`;
}
function bar(t, w, label, cmd, pad = 40) {
  return `<rect x="${pad}" y="31" width="12" height="12" rx="2.5" class="l3"/>` +
    T(pad + 20, 43, label, { size: 16, bold: 1, fill: t.text }) +
    T(pad + 20 + label.length * 9.6 + 14, 43, cmd, { size: 13, fill: t.sub }) +
    (SAMPLE ? T(w - pad, 43, "Sample data", { size: 12, fill: t.sub, anchor: "end" }) : "");
}

// ---------- icons ----------
const LINE = {
  linkedin: `<g fill="CLR"><rect x="3" y="9.5" width="3.2" height="11" rx=".6"/><circle cx="4.6" cy="5.2" r="2"/><path d="M9.4 9.5h3v1.6c.6-1.1 1.8-1.9 3.5-1.9 3 0 4.1 1.9 4.1 4.8v6.5h-3.2v-5.7c0-1.4-.5-2.3-1.8-2.3-1.4 0-2.4 1-2.4 2.6v5.4H9.4z"/></g>`,
  email: `<g fill="none" stroke="CLR" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M3.5 7.5l8.5 6 8.5-6"/></g>`,
  onesignal: `<g fill="none" stroke="CLR" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5a5.5 5.5 0 0 0-5.5 5.5v3.3L4.5 16h15l-2-3.7V9A5.5 5.5 0 0 0 12 3.5z"/><path d="M10 19a2 2 0 0 0 4 0"/></g>`,
  code: `<g fill="none" stroke="CLR" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></g>`
};
const SI = {
  "TypeScript": "siTypescript", "JavaScript": "siJavascript", "Node.js": "siNodedotjs", "React": "siReact",
  "Cloudflare Workers": "siCloudflareworkers", "Supabase": "siSupabase", "PostgreSQL": "siPostgresql",
  "Android": "siAndroid", "Figma": "siFigma", "Vercel": "siVercel", "GitHub Actions": "siGithubactions",
  "Git": "siGit", "Resend": "siResend", "Python": "siPython", "Flutter": "siFlutter",
  instagram: "siInstagram", github: "siGithub"
};
const OVERRIDE = { dark: { Flutter: "#54C5F8" }, light: { JavaScript: "#D4B800" } };
function icon(name, x, y, size, color, t) {
  const g = (inner) => `<g transform="translate(${fx(x)} ${fx(y)}) scale(${fx(size / 24)})">${inner}</g>`;
  if (name === "OneSignal" || name === "onesignal") return g(LINE.onesignal.replace(/CLR/g, color || t.text));
  if (LINE[name]) return g(LINE[name].replace(/CLR/g, color || t.text));
  const key = SI[name] || Object.keys(si).find((k) => si[k]?.title?.toLowerCase() === String(name).toLowerCase());
  const ic = key && si[key];
  if (!ic) return g(LINE.code.replace(/CLR/g, color || t.text));
  let c = color;
  if (!c) {
    c = "#" + ic.hex;
    const ov = OVERRIDE[t.dark ? "dark" : "light"][name];
    if (ov) c = ov;
    else if (t.dark && lum(c) < 0.1) c = t.text;
    else if (!t.dark && lum(c) > 0.85) c = t.text;
  }
  return g(`<path fill="${c}" d="${ic.path}"/>`);
}

// ---------- 5x7 pixel font ----------
const F = {
  A: "01110,10001,10001,11111,10001,10001,10001", B: "11110,10001,10001,11110,10001,10001,11110",
  C: "01110,10001,10000,10000,10000,10001,01110", D: "11110,10001,10001,10001,10001,10001,11110",
  E: "11111,10000,10000,11110,10000,10000,11111", F: "11111,10000,10000,11110,10000,10000,10000",
  G: "01110,10001,10000,10111,10001,10001,01111", H: "10001,10001,10001,11111,10001,10001,10001",
  I: "01110,00100,00100,00100,00100,00100,01110", J: "00111,00010,00010,00010,00010,10010,01100",
  K: "10001,10010,10100,11000,10100,10010,10001", L: "10000,10000,10000,10000,10000,10000,11111",
  M: "10001,11011,10101,10101,10001,10001,10001", N: "10001,11001,10101,10011,10001,10001,10001",
  O: "01110,10001,10001,10001,10001,10001,01110", P: "11110,10001,10001,11110,10000,10000,10000",
  Q: "01110,10001,10001,10001,10101,10010,01101", R: "11110,10001,10001,11110,10100,10010,10001",
  S: "01111,10000,10000,01110,00001,00001,11110", T: "11111,00100,00100,00100,00100,00100,00100",
  U: "10001,10001,10001,10001,10001,10001,01110", V: "10001,10001,10001,10001,10001,01010,00100",
  W: "10001,10001,10001,10101,10101,11011,10001", X: "10001,10001,01010,00100,01010,10001,10001",
  Y: "10001,10001,01010,00100,00100,00100,00100", Z: "11111,00001,00010,00100,01000,10000,11111",
  0: "01110,10001,10011,10101,11001,10001,01110", 1: "00100,01100,00100,00100,00100,00100,01110",
  2: "01110,10001,00001,00010,00100,01000,11111", 3: "11110,00001,00001,01110,00001,00001,11110",
  4: "00010,00110,01010,10010,11111,00010,00010", 5: "11111,10000,11110,00001,00001,10001,01110",
  6: "00110,01000,10000,11110,10001,10001,01110", 7: "11111,00001,00010,00100,01000,01000,01000",
  8: "01110,10001,10001,01110,10001,10001,01110", 9: "01110,10001,10001,01111,00001,00010,01100",
  "-": "00000,00000,00000,11111,00000,00000,00000", " ": "00000,00000,00000,00000,00000,00000,00000"
};

// ---------- face grid from the photo ----------
const FACE = await (async () => {
  const photoPath = join(root, cfg.photo);
  const meta = await sharp(photoPath).metadata();
  const pf = cfg.photoFace;
  let size = Math.round(pf.width * meta.width);
  size = Math.min(size, meta.width, meta.height);
  const left = Math.max(0, Math.min(meta.width - size, Math.round(pf.cx * meta.width - size / 2)));
  const top = Math.max(0, Math.min(meta.height - size, Math.round(pf.cy * meta.height - size / 2)));
  const buf = await sharp(photoPath).extract({ left, top, width: size, height: size }).greyscale().resize(40, 40).raw().toBuffer();
  const m = pf.mask;
  const inMask = (c, r, v) => {
    const dx = (c + 0.5 - m.cx) / m.rx, dy = (r + 0.5 - m.cy) / m.ry;
    if (dx * dx + dy * dy > 1) return false;
    const ix = (c + 0.5 - m.cx) / m.innerRx, iy = (r + 0.5 - m.cy) / m.innerRy;
    return ix * ix + iy * iy <= 1 || v < m.wall;
  };
  const masked = [];
  const mask = new Uint8Array(1600);
  for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++) {
    const v = buf[r * 40 + c];
    if (inMask(c, r, v)) { mask[r * 40 + c] = 1; masked.push(v); }
  }
  masked.sort((a, b) => a - b);
  const lo = masked[Math.floor(masked.length * 0.02)], hi = masked[Math.floor(masked.length * 0.98)];
  return (dark) => {
    const out = new Uint8Array(1600);
    for (let i = 0; i < 1600; i++) {
      if (!mask[i]) continue;
      let b = Math.max(0, Math.min(1, (buf[i] - lo) / (hi - lo || 1)));
      b = b * 0.5 + b * b * (3 - 2 * b) * 0.5;
      b = dark ? b ** 0.85 : (1 - b) ** 0.95;
      out[i] = 1 + Math.round(b * 5);
    }
    return out;
  };
})();

// ---------- data ----------
function buildDays() {
  if (gh?.days?.length) return gh.days.map((d) => ({ date: d.date, n: d.contributionCount }));
  const r = rng(42), out = [], now = new Date();
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let i = 370; i >= 0; i--) {
    const dt = new Date(end - i * 86400000);
    out.push({ date: dt.toISOString().slice(0, 10), n: r() < 0.5 ? 0 : 1 + Math.floor(r() * r() * 12) });
  }
  return out;
}
const DAYS = buildDays();
const dateFmt = (s) => new Date(s + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
function streaks(days) {
  let best = { len: 0, start: 0, end: -1 }, cur = null;
  days.forEach((d, i) => {
    if (d.n > 0) { if (!cur) cur = { start: i, len: 0 }; cur.len++; if (cur.len > best.len) best = { len: cur.len, start: cur.start, end: i }; }
    else cur = null;
  });
  let i = days.length - 1;
  if (i >= 0 && days[i].n === 0) i--;
  let e = i;
  while (i >= 0 && days[i].n > 0) i--;
  const current = e >= 0 && e > i ? { len: e - i, start: i + 1, end: e } : { len: 0, start: 0, end: -1 };
  return { best, current };
}
const STREAK = streaks(DAYS);
const STATS = gh
  ? { Commits: gh.commits, PRs: gh.prs, Issues: gh.issues, Stars: gh.stars, Repos: gh.repos }
  : { Commits: 240, PRs: 18, Issues: 9, Stars: 12, Repos: 14 };
const TOTAL = gh ? gh.totalContributions : DAYS.reduce((a, d) => a + d.n, 0);
function langPercents() {
  const src = gh?.languages && Object.keys(gh.languages).length ? gh.languages : { TypeScript: 48, JavaScript: 22, Python: 12, Kotlin: 10, Other: 8 };
  const sorted = Object.entries(src).sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 4);
  const rest = sorted.slice(4).reduce((a, [, v]) => a + v, 0);
  if (rest > 0) top.push(["Other", rest]);
  const total = top.reduce((a, [, v]) => a + v, 0);
  const raw = top.map(([n, v]) => [n, (v / total) * 100]);
  const cells = raw.map(([n, p]) => [n, Math.floor(p), p - Math.floor(p)]);
  let left = 100 - cells.reduce((a, c) => a + c[1], 0);
  [...cells].sort((a, b) => b[2] - a[2]).forEach((c) => { if (left > 0) { c[1]++; left--; } });
  return cells.map(([n, c]) => ({ name: n, pct: c }));
}

// ---------- shared CSS ----------
function css(t) {
  const L = t.lv.map((c, i) => `.l${i}{fill:${c}}`).join("");
  let S = "";
  for (let i = 1; i <= 6; i++) {
    const u = (i - 1) / 5, seg = Math.min(2, Math.floor(u * 3)), f = u * 3 - seg;
    S += `.s${i}{fill:${lerp(t.lv[1 + seg], t.lv[2 + seg], f)}}`;
  }
  return `text{font-family:'JB',ui-monospace,Menlo,Consolas,monospace}${L}${S}
.p,.f,.t,.fl,.g,.n{animation-duration:${DUR}s;animation-iteration-count:infinite;animation-fill-mode:backwards;animation-delay:var(--d,0s)}
.p,.t,.fl,.g,.n{transform-box:fill-box;transform-origin:center}
.p{animation-name:pop}.f{animation-name:fade}.t{animation-name:drop}.fl{animation-name:flip}
.g{animation-name:grow;transform-origin:top}
.n{animation-name:pop,shine;animation-duration:${DUR}s,${DUR}s;animation-delay:var(--d,0s),var(--s,0s);animation-fill-mode:backwards,none}
@keyframes pop{0%{opacity:0;transform:scale(0)}2.5%{opacity:1;transform:scale(1.18)}4.5%,87%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(0)}}
@keyframes fade{0%{opacity:0}4%,87%{opacity:1}93%,100%{opacity:0}}
@keyframes drop{0%{opacity:0;transform:translateY(-26px)}4%{opacity:1;transform:translateY(2px)}5.5%,87%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(-26px)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}5%,87%{opacity:1;transform:scaleX(1)}93%,100%{opacity:0;transform:scaleX(0)}}
@keyframes grow{0%{transform:scaleY(0)}8%,87%{transform:scaleY(1)}93%,100%{transform:scaleY(0)}}
@keyframes shine{0%,34%{fill:${t.lv[3]}}40%{fill:${t.lv[4]}}46%,100%{fill:${t.lv[3]}}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
}

async function finish(name, themeName, w, h, body, label) {
  const t = THEMES[themeName];
  const texts = [...body.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => unesc(m[1])).join("");
  const chars = [...new Set(texts + " ")].join("");
  const [reg, bold] = await Promise.all([
    subsetFont(fontReg, chars, { targetFormat: "woff2" }),
    subsetFont(fontBold, chars, { targetFormat: "woff2" })
  ]);
  const ff = (buf, wt) => `@font-face{font-family:'JB';font-weight:${wt};src:url(data:font/woff2;base64,${buf.toString("base64")}) format('woff2')}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title><style>${ff(reg, 400)}${ff(bold, 700)}${css(t)}</style><rect x=".75" y=".75" width="${w - 1.5}" height="${h - 1.5}" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1.5"/>${body}</svg>`;
  await writeFile(join(here, "cards", `${name}-${themeName}.svg`), svg);
  return svg;
}

// ---------- cards ----------
function cardHeader(t) {
  const W = 1280, H = 420;
  let b = "";
  const gx = 40, gy = 30, pitch = 9, s = 7.6;
  const shades = FACE(t.dark);
  const empty = [];
  let rects = "";
  for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++) {
    const sh = shades[r * 40 + c], x = gx + c * pitch, y = gy + r * pitch;
    if (!sh) empty.push([x, y]);
    else rects += `<rect class="p s${sh}" x="${x}" y="${y}" width="${s}" height="${s}" rx="1.8" style="--d:${fx((r + c) * 0.03)}s"/>`;
  }
  b += squares(empty, s, t.lv[0]) + rects;

  const name = cfg.name.toUpperCase();
  const glyphs = [...name].map((ch) => (F[ch] || F[" "]).split(","));
  const nameCols = glyphs.length * 5 + (glyphs.length - 1);
  const cols = Math.max(33, nameCols + 4), rows = 9;
  const rx0 = 452, rw = 788, ry0 = 40;
  const p = rw / cols, sq = p * 0.82;
  const startCol = Math.floor((cols - nameCols) / 2), startRow = 1;
  const lit = new Map();
  glyphs.forEach((g, gi) => g.forEach((row, ri) => [...row].forEach((ch, ci) => {
    if (ch === "1") lit.set((startRow + ri) * cols + startCol + gi * 6 + ci, startCol + gi * 6 + ci);
  })));
  const rnd = rng(7);
  const byLevel = [[], [], []];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const q = rnd(), lvl = q < 0.55 ? 0 : q < 0.92 ? 1 : 2;
    byLevel[lvl].push([rx0 + c * p, ry0 + r * p]);
  }
  byLevel.forEach((cells, i) => { b += squares(cells, sq, t.lv[i]); });
  for (const [idx, col] of lit) {
    const r = Math.floor(idx / cols), c = idx % cols;
    b += `<rect class="n l3" x="${fx(rx0 + c * p)}" y="${fx(ry0 + r * p)}" width="${fx(sq)}" height="${fx(sq)}" rx="3.5" style="--d:${fx(1 + col * 0.06)}s;--s:${fx(col * 0.07)}s"/>`;
  }
  // role split over two lines at the "|" marks
  const parts = cfg.role.split("|").map((s) => s.trim());
  let bestK = 1, bestDiff = Infinity;
  for (let k = 1; k < parts.length; k++) {
    const a = parts.slice(0, k).join(" | ").length, c = parts.slice(k).join(" | ").length;
    if (Math.abs(a - c) < bestDiff) { bestDiff = Math.abs(a - c); bestK = k; }
  }
  const lines = parts.length > 1 ? [parts.slice(0, bestK).join(" | "), parts.slice(bestK).join(" | ")] : [parts[0]];
  const maxLen = Math.max(...lines.map((l) => l.length));
  const rs = Math.min(21, rw / (0.6 * maxLen));
  const y1 = ry0 + rows * p + 52;
  lines.forEach((l, i) => { b += T(rx0, y1 + i * (rs + 10), l, { size: rs, bold: 1, fill: t.text, delay: 2.2 + i * 0.3 }); });
  const yl = y1 + lines.length * (rs + 10) + 14;
  b += `<rect class="p l3" x="${rx0}" y="${yl - 11}" width="11" height="11" rx="2.5" style="--d:2.8s"/>` + T(rx0 + 22, yl, cfg.location, { size: 15, fill: t.sub, delay: 2.8 });
  return { w: W, h: H, body: b, label: `${cfg.name}, ${cfg.role}, ${cfg.location}` };
}

function cardAbout(t) {
  const W = 1280, items = cfg.about, rowY = (i) => 100 + i * 46, H = rowY(items.length - 1) + 44;
  let b = bar(t, W, "about", "git log --graph");
  const n = items.length;
  if (n > 1) b += `<rect class="g l3" x="62.75" y="${rowY(0)}" width="2.5" height="${rowY(n - 1) - rowY(0)}" style="--d:.4s"/>`;
  items.forEach((it, i) => {
    const d = 0.6 + i * 0.45, y = rowY(i);
    const hash = createHash("sha1").update(it.message + it.when).digest("hex").slice(0, 7);
    b += i === 0
      ? `<rect class="p" x="58" y="${y - 11}" width="12" height="12" rx="2.5" fill="${t.bg}" stroke="${t.lv[3]}" stroke-width="2.5" style="--d:${fx(d)}s"/>`
      : `<rect class="p l3" x="58" y="${y - 11}" width="12" height="12" rx="2.5" style="--d:${fx(d)}s"/>`;
    b += T(96, y, hash, { size: 16, fill: t.sub, delay: d + 0.15 });
    let mx = 96 + 7 * 9.6 + 16;
    if (i === 0) {
      b += T(mx, y, "(HEAD -> main)", { size: 16, bold: 1, fill: t.lv[3], delay: d + 0.15 });
      mx += 14 * 9.6 + 16;
    }
    b += T(mx, y, it.message, { size: 16, bold: 1, fill: t.text, delay: d + 0.2 });
    b += T(W - 40, y, it.when, { size: 14, fill: t.sub, anchor: "end", delay: d + 0.25 });
  });
  return { w: W, h: H, body: b, label: "About: recent activity as a git log" };
}

function cardStack(t) {
  const W = 1280, per = 8, gap = 14, pad = 40, list = cfg.stack;
  const tw = (W - 2 * pad - (per - 1) * gap) / per;
  const rows = Math.ceil(list.length / per), H = Math.round(84 + rows * tw + (rows - 1) * gap + 34);
  let b = bar(t, W, "stack", `ls ~/stack | wc -l  ${list.length}`);
  list.forEach((nm, i) => {
    const r = Math.floor(i / per), c = i % per, x = pad + c * (tw + gap), y = 84 + r * (tw + gap);
    const size = Math.min(14, (tw - 16) / (0.6 * nm.length));
    b += `<g class="fl" style="--d:${fx(i * 0.14)}s"><rect x="${fx(x)}" y="${fx(y)}" width="${fx(tw)}" height="${fx(tw)}" rx="12" fill="${t.surf}" stroke="${t.border}" stroke-width="1.5"/>` +
      icon(nm, x + tw / 2 - 24, y + 28, 48, null, t) +
      T(x + tw / 2, y + tw - 24, nm, { size, bold: 1, fill: t.text, anchor: "middle" }) + `</g>`;
  });
  return { w: W, h: H, body: b, label: `Tech stack: ${list.join(", ")}` };
}

function cardStats(t) {
  const W = 630, H = 350, entries = Object.entries(STATS), base = 310, bh = 17, pitch = 21;
  let b = bar(t, W, "stats", "gh api graphql", 36);
  const cw = (W - 72) / entries.length;
  entries.forEach(([label, v], ci) => {
    const cx = 36 + ci * cw + cw / 2;
    const blocks = v <= 0 ? 0 : Math.min(10, Math.max(1, Math.ceil((Math.log10(v + 1) / 4) * 10)));
    for (let i = 0; i < blocks; i++) {
      const lvl = Math.max(1, Math.min(4, 1 + Math.round((i / 9) * 3)));
      b += `<rect class="t l${lvl}" x="${fx(cx - 28)}" y="${base - (i + 1) * pitch + 4}" width="56" height="${bh}" rx="3.5" style="--d:${fx(ci * 0.18 + i * 0.05)}s"/>`;
    }
    if (blocks === 0) b += `<rect x="${fx(cx - 28)}" y="${base - pitch + 4}" width="56" height="${bh}" rx="3" class="l0"/>`;
    b += T(cx, base - blocks * pitch - 8, num(v), { size: 22, bold: 1, fill: t.text, anchor: "middle", delay: ci * 0.18 + blocks * 0.05 + 0.2 });
    b += T(cx, base + 30, label, { size: 14, fill: t.sub, anchor: "middle" });
  });
  return { w: W, h: H, body: b, label: "GitHub stats: " + entries.map(([k, v]) => `${k} ${v}`).join(", ") };
}

function cardLangs(t) {
  const W = 630, H = 350, langs = langPercents();
  const colors = [t.lv[3], t.lv[4], t.lv[2], t.lv[1], null];
  let b = bar(t, W, "languages", "top by bytes", 36);
  let idx = 0;
  langs.forEach((l, li) => {
    for (let k = 0; k < l.pct; k++, idx++) {
      const r = Math.floor(idx / 10), c = idx % 10;
      const col = l.name === "Other" ? null : colors[li];
      b += `<rect class="p" x="${36 + c * 25}" y="${70 + r * 25}" width="21" height="21" rx="4" ${col ? `fill="${col}"` : `fill="${t.sub}" fill-opacity=".45"`} style="--d:${fx(idx * 0.022)}s"/>`;
    }
  });
  langs.forEach((l, li) => {
    const y = 100 + li * 44, col = l.name === "Other" ? null : colors[li];
    b += `<rect class="f" x="330" y="${y - 14}" width="16" height="16" rx="3.5" ${col ? `fill="${col}"` : `fill="${t.sub}" fill-opacity=".45"`} style="--d:2.4s"/>`;
    b += T(356, y, l.name, { size: 16, bold: 1, fill: t.text, delay: 2.4 });
    b += T(W - 36, y, l.pct + "%", { size: 16, fill: t.sub, anchor: "end", delay: 2.4 });
  });
  return { w: W, h: H, body: b, label: "Languages: " + langs.map((l) => `${l.name} ${l.pct}%`).join(", ") };
}

function cardStreak(t) {
  const W = 1280, H = 330, gx = 40, gy = 100, pitch = 17, s = 14;
  const first = new Date(DAYS[0].date + "T00:00:00Z").getUTCDay();
  const max = Math.max(1, ...DAYS.map((d) => d.n));
  const level = (n) => (n === 0 ? 0 : n / max <= 0.25 ? 1 : n / max <= 0.5 ? 2 : n / max <= 0.75 ? 3 : 4);
  let b = bar(t, W, "streak", "git log --since=1.year");
  const empty = [];
  let months = "", lastMonth = -1, lastCol = -9;
  const pos = (i) => ({ c: Math.floor((i + first) / 7), r: (i + first) % 7 });
  DAYS.forEach((d, i) => {
    const { c, r } = pos(i), x = gx + c * pitch, y = gy + r * pitch;
    if (r === 0) {
      const m = new Date(d.date + "T00:00:00Z").getUTCMonth();
      if (m !== lastMonth && c - lastCol >= 3) { months += T(x, gy - 10, new Date(d.date + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), { size: 11, fill: t.sub }); lastCol = c; }
      lastMonth = m;
    }
    const lv = level(d.n);
    if (lv === 0) empty.push([x, y]);
  });
  b += months + squares(empty, s, t.lv[0]);
  DAYS.forEach((d, i) => {
    const lv = level(d.n);
    if (!lv) return;
    const { c, r } = pos(i);
    b += `<rect class="p l${lv}" x="${gx + c * pitch}" y="${gy + r * pitch}" width="${s}" height="${s}" rx="2.5" style="--d:${fx(c * 0.04)}s"/>`;
  });
  const bs = STREAK.best;
  if (bs.len > 0) {
    const step = Math.min(0.08, 3 / bs.len);
    for (let i = bs.start; i <= bs.end; i++) {
      const { c, r } = pos(i);
      b += `<rect class="p l4" x="${gx + c * pitch}" y="${gy + r * pitch}" width="${s}" height="${s}" rx="2.5" stroke="${t.text}" stroke-width="1.4" style="--d:${fx(2.4 + (i - bs.start) * step)}s"/>`;
    }
  }
  // legend
  const ly = gy + 7 * pitch + 24;
  b += T(gx, ly + 11, "Less", { size: 12, fill: t.sub });
  for (let i = 0; i < 5; i++) b += `<rect class="l${i}" x="${gx + 40 + i * 20}" y="${ly}" width="14" height="14" rx="2.5"/>`;
  b += T(gx + 40 + 5 * 20 + 6, ly + 11, "More", { size: 12, fill: t.sub });
  b += T(gx, ly + 46, bs.len ? `Outlined squares: longest streak (${bs.len} days)` : "No streak yet", { size: 13, fill: t.sub });
  // stat blocks
  const sx = 1000;
  const blocks = [
    ["total contributions", num(TOTAL), "past year"],
    ["current streak", `${STREAK.current.len} days`, STREAK.current.len ? `${dateFmt(DAYS[STREAK.current.start].date)} - ${dateFmt(DAYS[STREAK.current.end].date)}` : "none right now"],
    ["longest streak", `${bs.len} days`, bs.len ? `${dateFmt(DAYS[bs.start].date)} - ${dateFmt(DAYS[bs.end].date)}` : "none yet"]
  ];
  blocks.forEach(([lab, val, dt], i) => {
    const y = 84 + i * 78, d = 1 + i * 0.3;
    b += T(sx, y, lab, { size: 13, fill: t.sub, delay: d });
    b += T(sx, y + 34, val, { size: 30, bold: 1, fill: t.text, delay: d });
    b += T(sx, y + 56, dt, { size: 12, fill: t.sub, delay: d });
  });
  return { w: W, h: H, body: b, label: `Contribution graph. ${num(TOTAL)} contributions, current streak ${STREAK.current.len} days, longest streak ${bs.len} days` };
}

function cardProjectsHeading(t) {
  const W = 1280, H = 86, n = cfg.projects.length;
  let b = bar(t, W, "projects", `ls ~/projects | wc -l  ${n}`).replace(SAMPLE ? /<text[^>]*>Sample data<\/text>/ : /$^/, "");
  for (let i = 0; i < 12; i++) b += `<rect class="p l${1 + (i % 4)}" x="${W - 40 - (12 - i) * 20}" y="31" width="12" height="12" rx="2.5" style="--d:${fx(0.4 + i * 0.12)}s"/>`;
  return { w: W, h: H, body: b, label: "Projects" };
}

function wrap(s, max) {
  const words = s.split(" "), lines = [];
  let cur = "";
  for (const w of words) { if ((cur + " " + w).trim().length > max) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }
  if (cur) lines.push(cur);
  return lines;
}
function cardProject(t, p, idx) {
  const W = 630, H = 196, d0 = idx * 0.25;
  let b = `<rect class="p l3" x="36" y="36" width="14" height="14" rx="3" style="--d:${fx(d0)}s"/>`;
  b += T(60, 50, p.name, { size: 22, bold: 1, fill: t.text, delay: d0 + 0.2 });
  const path = p.url.replace(/^https?:\/\/github\.com\//, "");
  b += T(W - 36, 48, path, { size: 12, fill: t.sub, anchor: "end", delay: d0 + 0.3 });
  wrap(p.description, 58).slice(0, 3).forEach((l, i) => { b += T(36, 90 + i * 22, l, { size: 15, fill: t.text, delay: d0 + 0.5 + i * 0.15 }); });
  b += `<rect class="p l4" x="36" y="154" width="12" height="12" rx="2.5" style="--d:${fx(d0 + 1)}s"/>`;
  b += T(56, 165, p.language, { size: 14, fill: t.sub, delay: d0 + 1 });
  let x = 56 + p.language.length * 8.4 + 22;
  p.tags.forEach((tag, i) => {
    const w = tag.length * 7.2 + 20;
    b += `<g class="f" style="--d:${fx(d0 + 1.2 + i * 0.15)}s"><rect x="${fx(x)}" y="148" width="${fx(w)}" height="24" rx="5" fill="none" stroke="${t.border}" stroke-width="1.5"/>${T(x + w / 2, 164, tag, { size: 12, fill: t.sub, anchor: "middle" })}</g>`;
    x += w + 8;
  });
  return { w: W, h: H, body: b, label: `${p.name}: ${p.description} (${p.language})` };
}

function cardLink(t, l, idx) {
  const W = 300, H = 86, d0 = idx * 0.25;
  let b = `<g class="p" style="--d:${fx(d0)}s">${icon(l.icon, 28, 29, 28, t.lv[3], t)}</g>`;
  b += T(74, 52, l.label, { size: 20, bold: 1, fill: t.text, delay: d0 + 0.2 });
  for (let i = 0; i < 3; i++) b += `<rect class="p l${1 + i}" x="${W - 28 - (3 - i) * 14}" y="${H - 26}" width="9" height="9" rx="2" style="--d:${fx(d0 + 0.5 + i * 0.15)}s"/>`;
  return { w: W, h: H, body: b, label: `${l.label} link` };
}

function cardFooter(t) {
  const W = 1280, H = 140, n = 40;
  let b = T(40, 46, "$", { size: 18, bold: 1, fill: t.lv[3], delay: 0.2 }) + T(62, 46, "git push origin main", { size: 18, fill: t.text, delay: 0.2 });
  const empty = [];
  for (let i = 0; i < n; i++) empty.push([40 + i * 18, 66]);
  b += squares(empty, 14, t.lv[0]);
  for (let i = 0; i < n; i++) b += `<rect class="p l${i < n * 0.34 ? 2 : 3}" x="${40 + i * 18}" y="66" width="14" height="14" rx="2.5" style="--d:${fx(0.6 + i * 0.05)}s"/>`;
  b += T(40 + n * 18 + 14, 78, "100%", { size: 14, fill: t.sub, delay: 2.9 });
  b += `<rect class="p l3" x="40" y="104" width="12" height="12" rx="2.5" style="--d:3.2s"/>` + T(62, 116, "Everything up-to-date", { size: 18, bold: 1, fill: t.text, delay: 3.2 });
  return { w: W, h: H, body: b, label: "git push origin main. Everything up-to-date" };
}

// ---------- build ----------
await rm(join(here, "cards"), { recursive: true, force: true });
await mkdir(join(here, "cards"), { recursive: true });

const specs = [
  ["header", cardHeader], ["about", cardAbout], ["stack", cardStack], ["stats", cardStats], ["langs", cardLangs],
  ["streak", cardStreak], ["projects", cardProjectsHeading],
  ...cfg.projects.map((p, i) => [`project-${i + 1}`, (t) => cardProject(t, p, i)]),
  ...cfg.links.map((l, i) => [`link-${i + 1}`, (t) => cardLink(t, l, i)]),
  ["footer", cardFooter]
];
const alts = {};
for (const [name, fn] of specs) {
  for (const tn of ["light", "dark"]) {
    const c = fn(THEMES[tn]);
    alts[name] = c.label;
    await finish(name, tn, c.w, c.h, c.body, c.label);
  }
}

// ---------- README ----------
const pic = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" alt="${esc(alts[name])}" width="${width}"></picture>`;
const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const readme = `<div align="center">

${pic("header", "100%")}

${pic("about", "100%")}

${pic("stack", "100%")}

${pic("stats", "49%")}
${pic("langs", "49%")}

${pic("streak", "100%")}

${pic("projects", "100%")}

${cfg.projects.map((p, i) => link(p.url, pic(`project-${i + 1}`, "49%"))).join("\n")}

${cfg.links.map((l, i) => link(l.url, pic(`link-${i + 1}`, "23%"))).join("\n")}

${pic("footer", "100%")}

</div>
`;
await writeFile(join(root, "README.md"), readme);

// ---------- local preview page ----------
const prev = (theme) => `<section class="${theme}"><h2>${theme} mode</h2><div class="readme">` +
  readme.replace(/<picture>[\s\S]*?<img src="profile\/cards\/([^"]+)-light\.svg" alt="([^"]*)" width="([^"]+)"><\/picture>/g, (_, n, a, w) => `<img src="cards/${n}-${theme}.svg" alt="${a}" width="${w}">`)
    .replace(/<div align="center">|<\/div>/g, "") + `</div></section>`;
await writeFile(join(here, "preview.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profile preview</title>
<style>body{margin:0;font-family:system-ui,sans-serif}section{padding:24px 16px}section.light{background:#fff;color:#1f2328}section.dark{background:#0d1117;color:#e6edf3}
h2{margin:0 0 12px;font-size:14px;font-weight:600;opacity:.7;text-transform:uppercase;letter-spacing:.08em}
.readme{max-width:888px;margin:0 auto;text-align:center;font-size:0}.readme img{max-width:100%;vertical-align:top;margin:6px 0.4%}.readme a{text-decoration:none}</style></head>
<body>${prev("light")}${prev("dark")}</body></html>`);

console.log(`Rendered ${specs.length * 2} SVG cards${SAMPLE ? " (sample data)" : ""} and README.md`);
