/* Liest Zählerstände aus einem Foto. Läuft vollständig auf dem Gerät.
   Rollenzählwerk: neuronales Netz aus "meter-digits-recognizer" (Ardi Loot, MIT-Lizenz).
   LCD-Anzeige: eigene Auswertung der sieben Segmente. */
(function (root) {
'use strict';
const W = 20, H = 32, CH = [3, 32, 32, 64, 64, 128, 128], NONE = 10;
let net = null, DL = Infinity; const late = () => DL < Infinity && performance.now() > DL; // Zeitlimit je Bild beim Scannen

function half(h) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * f / 1024) }
/* model.bin: float16, je Schicht Gewichte [3*3][ein][aus], Bias; zuletzt fc [ein][11], Bias */
function loadModel(buf) {
  const u = new Uint16Array(buf), all = new Float32Array(u.length); for (let i = 0; i < u.length; i++) all[i] = half(u[i]);
  let p = 0; const take = n => all.subarray(p, p += n); net = { c: [] };
  for (let i = 0; i < 6; i++) net.c.push([take(9 * CH[i] * CH[i + 1]), take(CH[i + 1])]);
  net.fw = take(1024 * 11); net.fb = take(11);
  if (p !== all.length) { net = null; throw Error('Modell beschädigt') }
}
function conv(x, h, w, ci, co, wt, bias) {
  const y = new Float32Array(h * w * co);
  for (let i = 0; i < y.length; i += co) y.set(bias, i);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) for (let k = 0; k < ci; k++) {
    const v = x[(r * w + c) * ci + k]; if (v === 0) continue;
    for (let a = 0; a < 3; a++) { const R = r + 1 - a; if (R < 0 || R >= h) continue;
      for (let b = 0; b < 3; b++) { const C = c + 1 - b; if (C < 0 || C >= w) continue;
        let o = (R * w + C) * co, q = ((a * 3 + b) * ci + k) * co; for (const e = o + co; o < e; o++, q++) y[o] += v * wt[q] } } }
  for (let i = 0; i < y.length; i++) if (y[i] < 0) y[i] = 0;
  return y;
}
function pool(x, h, w, c) {
  const H2 = h >> 1, W2 = w >> 1, y = new Float32Array(H2 * W2 * c);
  for (let r = 0; r < H2; r++) for (let q = 0; q < W2; q++) for (let k = 0; k < c; k++) { const i = (2 * r * w + 2 * q) * c + k;
    y[(r * W2 + q) * c + k] = Math.max(x[i], x[i + c], x[i + w * c], x[i + w * c + c]) }
  return y;
}
function classify(x) {
  let h = H, w = W;
  for (let i = 0; i < 6; i++) { x = conv(x, h, w, CH[i], CH[i + 1], net.c[i][0], net.c[i][1]); if (i & 1) { x = pool(x, h, w, CH[i + 1]); h >>= 1; w >>= 1 } }
  const o = Array.from(net.fb); // Reihenfolge des Trainings: Kanal, Zeile, Spalte
  for (let k = 0; k < 128; k++) for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) { const v = x[(r * 2 + c) * 128 + k]; if (v) for (let j = 0, q = (k * 8 + r * 2 + c) * 11; j < 11; j++) o[j] += v * net.fw[q + j] }
  const m = Math.max(...o), e = o.map(v => Math.exp(v - m)), s = e.reduce((a, b) => a + b); return e.map(v => v / s);
}

/* ---------- Geometrie ---------- */
/* Bild: {data: RGBA, width, height}. Rahmen: a = Mitte erste Ziffer, b = Mitte letzte Ziffer */
function sample(im, X, Y, out, i) {
  X = Math.min(Math.max(X, 0), im.width - 1.001); Y = Math.min(Math.max(Y, 0), im.height - 1.001);
  const x = X | 0, y = Y | 0, fx = X - x, fy = Y - y, d = im.data, p = (y * im.width + x) * 4, q = p + im.width * 4;
  for (let k = 0; k < 3; k++) { const s = 2 - k; // BGR
    out[i + k] = ((d[p + s] * (1 - fx) + d[p + 4 + s] * fx) * (1 - fy) + (d[q + s] * (1 - fx) + d[q + 4 + s] * fx) * fy) / 255 }
}
function cell(im, a, b, n, i, wr = .78, asp = 1.35) {
  const dx = (b.x - a.x) / (n - 1), dy = (b.y - a.y) / (n - 1), x = new Float32Array(H * W * 3), cx = a.x + dx * i, cy = a.y + dy * i;
  const ss = Math.hypot(dx, dy) * asp / H > 1.8 ? 2 : 1, t = new Float32Array(3); // bei großen Ziffern mitteln
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) for (let s = 0; s < ss * ss; s++) {
    const u = ((c + (s % ss + .5) / ss) / W - .5) * wr, v = ((r + ((s / ss | 0) + .5) / ss) / H - .5) * asp;
    sample(im, cx + dx * u - dy * v, cy + dy * u + dx * v, t, 0); const o = (r * W + c) * 3; for (let k = 0; k < 3; k++) x[o + k] += t[k] / ss / ss }
  return x;
}
const best = p => { let j = 0; for (let i = 1; i < 11; i++) if (p[i] > p[j]) j = i; return j };
function readAt(im, a, b, n) {
  const P = []; for (let i = 0; i < n; i++) P.push(classify(cell(im, a, b, n, i)));
  const digits = P.map(p => { const j = best(p); return { d: j === NONE ? null : j, p: p[j] } });
  return { a, b, digits, score: P.reduce((s, p) => s + Math.max(...p.slice(0, 10)), 0) / n };
}

/* ---------- Zählwerk im Foto suchen: helle Ziffern auf dunklem Grund, gleich hoch, gleicher Abstand ---------- */
function gray(im, box, max) {
  const s = Math.min(1, max / Math.max(box.w, box.h)), w = Math.max(8, box.w * s | 0), h = Math.max(8, box.h * s | 0), g = new Float32Array(w * h), n = Math.max(1, Math.round(1 / s));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0, c = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = Math.min(im.width - 1, Math.max(0, box.x + (x + (i + .5) / n) / s | 0)), Y = Math.min(im.height - 1, Math.max(0, box.y + (y + (j + .5) / n) / s | 0)), p = (Y * im.width + X) * 4; t += .3 * im.data[p] + .59 * im.data[p + 1] + .11 * im.data[p + 2]; c++ }
    g[y * w + x] = t / c }
  return { g, w, h, s, box };
}
function integral(g, w, h) { const I = new Float64Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + r } } return I }
function mean(I, w, h, x, y, r, ry = r) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - ry), y1 = Math.min(h, y + ry + 1), q = w + 1; return (I[y1 * q + x1] - I[y0 * q + x1] - I[y1 * q + x0] + I[y0 * q + x0]) / ((x1 - x0) * (y1 - y0)) }
function comps(mask, w, h) {
  const seen = new Uint8Array(w * h), out = [], st = [];
  for (let i = 0; i < mask.length; i++) if (mask[i] && !seen[i]) { let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0; const px = []; seen[i] = 1; st.push(i);
    while (st.length) { const p = st.pop(), x = p % w, y = p / w | 0; n++; px.push(p); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) { const q = b * w + a; if (mask[q] && !seen[q]) { seen[q] = 1; st.push(q) } } }
    out.push({ px, x0, x1, y0, y1, n, w: x1 - x0 + 1, h: y1 - y0 + 1, x: (x0 + x1) / 2, y: (y0 + y1) / 2 }) }
  return out;
}
function rows(G, n) {
  const { g, w, h } = G, I = integral(g, w, h), C = [];
  for (const r of [9, 18, 32]) for (const k of [1.22, 1.5]) {
    const m = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = mean(I, w, h, x, y, r); m[y * w + x] = g[y * w + x] > a * k + 6 ? 1 : 0 }
    const L = comps(m, w, h).filter(c => c.h >= 11 && c.h <= 130 && c.h / c.w >= 1.05 && c.h / c.w <= 9 && c.h < r * 5);
    for (const a of L) for (const b of L) { const dx = b.x - a.x, dy = b.y - a.y, p = Math.hypot(dx, dy); if (dx <= 0 || Math.abs(dy) > dx * .35 || p < a.h * .6 || p > a.h * 1.9 || Math.abs(a.h - b.h) > a.h * .2) continue;
      const hit = []; for (let i = -n + 1; i < n; i++) { const X = a.x + dx * i, Y = a.y + dy * i, t = L.find(c => Math.abs(c.x - X) < p * (.14 + .02 * Math.abs(i)) && Math.abs(c.y - Y) < p * (.16 + .04 * Math.abs(i)) && Math.abs(c.h - a.h) < a.h * .28); if (t) hit.push([i, t]) }
      if (hit.length < Math.min(4, n)) continue;
      // Ausgleichsgerade durch alle Treffer
      const N = hit.length, mi = hit.reduce((s, q) => s + q[0], 0) / N, mx = hit.reduce((s, q) => s + q[1].x, 0) / N, my = hit.reduce((s, q) => s + q[1].y, 0) / N, v = hit.reduce((s, q) => s + (q[0] - mi) ** 2, 0) || 1;
      C.push({ N, sx: hit.reduce((s, q) => s + (q[0] - mi) * (q[1].x - mx), 0) / v, sy: hit.reduce((s, q) => s + (q[0] - mi) * (q[1].y - my), 0) / v, mi, mx, my, lo: hit[0][0], hi: hit[N - 1][0] }) } }
  C.sort((a, b) => b.N - a.N); const out = [];
  for (const c of C) { if (out.some(o => Math.abs((o.mx - o.sx * o.mi) - (c.mx - c.sx * c.mi)) % c.sx < c.sx * .15 && Math.abs(o.my - c.my) < c.sx * .5 && Math.abs(o.sx - c.sx) < c.sx * .06)) continue; out.push(c); if (out.length > 4) break }
  return out;
}
function search(im, n, box) {
  const G = gray(im, box, 1100), to = (c, i) => ({ x: (c.mx + c.sx * (i - c.mi)) / G.s + box.x, y: (c.my + c.sy * (i - c.mi)) / G.s + box.y }), all = [];
  for (const c of rows(G, n)) { if (late()) break; const memo = {}, at = i => memo[i] ??= Math.max(...classify(cell(im, to(c, i), to(c, i + n - 1), n, 0)).slice(0, 10));
    for (let s = c.hi - n; s <= c.lo + 1; s++) { const a = to(c, s), b = to(c, s + n - 1); if (a.x < 0 || b.x > im.width) continue;
      let t = 0; for (let i = 0; i < n; i++) t += at(s + i); all.push({ t: t / n, a, b }) }
    if (all.some(q => q.t > .97)) break }
  all.sort((p, q) => q.t - p.t); if (!all.length || all[0].t < .6) return null;
  // Bei knappem Ergebnis auch um eine Stelle versetzte Rahmen verfeinern
  let top = null; for (const q of all.slice(0, all[0].t > .97 ? 1 : 3)) { let r = climb(im, readAt(im, q.a, q.b, n), n, 10);
    if (r.score < .97) for (const k of [1, -1]) { const x = (r.b.x - r.a.x) / (n - 1) * k, y = (r.b.y - r.a.y) / (n - 1) * k, m = readAt(im, { x: r.a.x + x, y: r.a.y + y }, { x: r.b.x + x, y: r.b.y + y }, n); if (m.score > r.score) { r = m; break } }
    if (!top || r.score > top.score) top = r; if (top.score > .97) break }
  return top.score > .72 ? top : null;
}
/* Rahmen in kleinen Schritten verbessern */
function climb(im, r, n, left = 26) {
  const cur = { r, st: .22 };
  while (left > 0 && !late() && cur.r.score < .97 && cur.st > .04) { const { a, b } = cur.r, p = Math.hypot(b.x - a.x, b.y - a.y) / (n - 1), d = p * cur.st; let hit = null;
    for (const [ax, ay, bx, by] of [[0, 1, 0, 1], [0, -1, 0, -1], [1, 0, 1, 0], [-1, 0, -1, 0], [-1, 0, 1, 0], [1, 0, -1, 0], [0, 1, 0, -1], [0, -1, 0, 1]]) { if (left-- <= 0) break;
      const t = readAt(im, { x: a.x + ax * d, y: a.y + ay * d }, { x: b.x + bx * d, y: b.y + by * d }, n); if (t.score > (hit || cur.r).score + .004) hit = t }
    if (hit) cur.r = hit; else cur.st /= 2 }
  return cur.r;
}
function findRoll(im, { n, frame, manual }) {
  if (manual) return climb(im, readAt(im, frame.a, frame.b, n), n);
  if (frame) { const p = Math.hypot(frame.b.x - frame.a.x, frame.b.y - frame.a.y) / (n - 1), x = Math.max(0, frame.a.x - p * 2 | 0), y = Math.max(0, Math.min(frame.a.y, frame.b.y) - p * 2.5 | 0),
      box = { x, y, w: Math.min(im.width - x, p * (n + 3) | 0), h: Math.min(im.height - y, p * 5 | 0) }; const r = search(im, n, box); if (r) return climb(im, r, n) }
  const r = search(im, n, { x: 0, y: 0, w: im.width, h: im.height }); if (r) return climb(im, r, n);
  return frame ? climb(im, readAt(im, frame.a, frame.b, n), n) : null;
}

/* Rote Nachkommastellen als Probe: sitzt der Rahmen um eine Stelle daneben, wird er verschoben */
function reds(im, a, b, n, i) { const dx = (b.x - a.x) / (n - 1), dy = (b.y - a.y) / (n - 1), t = new Float32Array(3); let r = 0, c = 0;
  for (let v = -.6; v <= .61; v += .1) for (let u = -.32; u <= .33; u += .08) { sample(im, a.x + dx * (i + u) - dy * v, a.y + dy * (i + u) + dx * v, t, 0); c++; if (t[2] > .15 && t[2] > t[1] * 1.9 && t[2] > t[0] * 1.6) r++ } return r / c }
function readRoll(im, o) {
  const r = findRoll(im, o), n = o.n, dec = o.dec ?? 3; if (!r || o.manual || !dec || n - dec < 2) return r;
  const q = []; for (let i = -2; i < n + 2; i++) q.push(reds(im, r.a, r.b, n, i)); const red = i => q[i + 2], dx = (r.b.x - r.a.x) / (n - 1), dy = (r.b.y - r.a.y) / (n - 1); let fit = null;
  for (const k of [0, 1, -1, 2, -2]) { let on = 1, off = 0; for (let i = n - dec + k; i < n + k; i++) if (i < n + 2) on = Math.min(on, red(i)); for (let i = Math.max(-2, k); i < n - dec + k; i++) off = Math.max(off, red(i)); if (on > .3 && off < on * .45) { fit = k; break } }
  if (!fit) return r; const m = climb(im, readAt(im, { x: r.a.x + dx * fit, y: r.a.y + dy * fit }, { x: r.b.x + dx * fit, y: r.b.y + dy * fit }, n), n, 10); return m.score > .6 ? m : r;
}

/* ---------- LCD: dunkle Segmente auf hellem Grund. a/b = Mitte des linken/rechten Rands der Anzeige ---------- */
const SEG = { 0x77: '0', 0x24: '1', 0x5d: '2', 0x6d: '3', 0x2e: '4', 0x6b: '5', 0x7b: '6', 0x25: '7', 0x27: '7', 0x7f: '8', 0x6f: '9', 0x3f: 'A', 0x7a: '6', 0x2f: '9' };
// Bits: 1 oben, 2 links oben, 4 rechts oben, 8 Mitte, 16 links unten, 32 rechts unten, 64 unten
function lcdRaster(im, a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y), hh = 100, ww = Math.round(hh / LCD), ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, g = new Float32Array(ww * hh), t = new Float32Array(3), k = len / ww;
  for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) { let s = 0; const q = Math.max(1, Math.min(3, Math.round(k)));
    for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const u = (x + (i + .5) / q) * k, v = (y + (j + .5) / q - hh / 2) * k; sample(im, a.x + ux * u - uy * v, a.y + uy * u + ux * v, t, 0); s += t[0] * .11 + t[1] * .59 + t[2] * .3 } g[y * ww + x] = s / q / q }
    // Dünne dunkle Striche hervorheben: Schließung (Maximum, dann Minimum) gegen das Bild
  const ext = (src, r, F) => { const t = new Float32Array(src.length), o = new Float32Array(src.length);
    for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) { let v = src[y * ww + x]; for (let i = Math.max(0, x - r); i <= Math.min(ww - 1, x + r); i++) v = F(v, src[y * ww + i]); t[y * ww + x] = v }
    for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) { let v = t[y * ww + x]; for (let i = Math.max(0, y - r); i <= Math.min(hh - 1, y + r); i++) v = F(v, t[i * ww + x]); o[y * ww + x] = v } return o };
  const cl = ext(ext(g, 6, Math.max), 6, Math.min), rel = g.map((v, i) => (cl[i] - v) / (cl[i] + .02));
  return { rel, ww, hh };
}
function lcdTry(im, a, b, cuts) {
  const { rel, ww, hh } = lcdRaster(im, a, b), mid = [];
  for (let y = hh * .3 | 0; y < hh * .7; y++) for (let x = ww * .08 | 0; x < ww * .92; x++) mid.push(rel[y * ww + x]); mid.sort((p, q) => p - q);
  const hi = mid[mid.length * .985 | 0]; if (hi < .14) return [];
  return cuts.map(k => ({ d: segments(rel, hi * k, ww, hh, .29, 1), s: segments(rel, Math.min(hi * k, .13), ww, hh, 0, .2, 16) }));
}
/* u0/u1 = Bereich der Anzeige: links klein die Kennung (A oder 2), rechts der Wert */
function segments(rel, th, ww, hh, u0, u1, min = 22) {
  const m = new Uint8Array(ww * hh); for (let i = 0; i < m.length; i++) m[i] = rel[i] > th ? 1 : 0;
  // Rand der Anzeige und Flecken entfernen
  const drop = c => c.n < 14 || c.x0 <= 1 || c.x1 >= ww - 2 || c.y0 <= 1 || c.y1 >= hh - 2 || c.w > hh * .75 || c.h > hh * .8 || c.y0 > hh * .85 || c.y1 < hh * .25;
  for (const c of comps(m, ww, hh)) if (drop(c) || c.x < u0 * ww || c.x > u1 * ww) for (const i of c.px) m[i] = 0;
  const digits = [], sum = (x, p, q) => { let s = 0; for (let y = p; y <= q; y++) s += m[y * ww + x]; return s };
  const spans = (p, q, gap) => { const o = []; for (let x = 0; x < ww; x++) if (sum(x, p, q)) { const l = o.at(-1); if (l && x - l[1] <= gap) l[1] = x; else o.push([x, x]) } return o };
  // Zeile der Ziffern: Oberkante und Unterkante, auf die sich die meisten Spalten einigen
  const V = spans(0, hh - 1, 1).map(([x0, x1]) => { let p = hh, q = 0; for (let y = 0; y < hh; y++) for (let x = x0; x <= x1; x++) if (m[y * ww + x]) { if (y < p) p = y; q = y } return { x0, x1, p, q, h: q - p + 1 } }).filter(v => v.h > min);
  let T = null; for (const v of V) { const s = V.filter(u => Math.abs(u.p - v.p) < v.h * .2 && Math.abs(u.q - v.q) < v.h * .2); if (!T || s.length > T.s.length || s.length === T.s.length && v.h > T.v.h) T = { v, s } }
  if (!T) return digits;
  const top = Math.min(...T.s.map(u => u.p)), bot = Math.max(...T.s.map(u => u.q)), dh = bot - top + 1, L = Math.min(...T.s.map(u => u.x0)), M = Math.max(...T.s.map(u => u.x1));
  const R = spans(top, bot, Math.max(1, dh * .05)).filter(r => r[1] >= L - dh * .1 && r[0] <= M + dh * .1), col = Array.from({ length: ww }, (_, x) => sum(x, top, bot));
  if (u1 === 1 && R.length && R.at(-1)[1] < ww * .8) return digits; // Der Wert steht immer rechtsbündig
  for (const [x0, x1] of R) { const w = x1 - x0 + 1; let s = 0; for (let x = x0; x <= x1; x++) s += col[x]; if (s < dh * .12) continue;
    if (w > dh * .85) { digits.push({ d: null, p: 0 }); continue }
    if (w < dh * .32) { const yy = []; for (let y = top; y <= bot; y++) for (let x = x0; x <= x1; x++) if (m[y * ww + x]) yy.push(y); if (yy.length && Math.max(...yy) - Math.min(...yy) > dh * .7) digits.push({ d: '1', p: .93 }); continue }
    const f = (u0, u1, v0, v1, ver) => { // Anteil der Linien quer zum Segment, die Tinte treffen
      const X0 = Math.round(x0 + u0 * (w - 1)), X1 = Math.round(x0 + u1 * (w - 1)), Y0 = Math.round(top + v0 * (dh - 1)), Y1 = Math.round(top + v1 * (dh - 1)); let h = 0, n = 0;
      if (ver) for (let y = Y0; y <= Y1; y++) { let q = 0; for (let x = X0; x <= X1; x++) q |= m[y * ww + x]; h += q; n++ } else for (let x = X0; x <= X1; x++) { let q = 0; for (let y = Y0; y <= Y1; y++) q |= m[y * ww + x]; h += q; n++ }
      return h / n };
    const S = [f(.35, .65, 0, .2), f(0, .34, .2, .36, 1), f(.66, 1, .2, .36, 1), f(.35, .65, .4, .6), f(0, .34, .64, .8, 1), f(.66, 1, .64, .8, 1), f(.35, .65, .8, 1)];
    let bits = 0; S.forEach((v, i) => { if (v > .5) bits |= 1 << i }); const d = SEG[bits]; digits.push({ d: d ?? null, p: d == null ? 0 : Math.min(.97, Math.min(...S.map(v => Math.abs(v - .5) * 2)) * .5 + .48) }) }
  // Abstände: Ziffern sitzen in festem Raster, zerfallene Ziffern stünden zu dicht
  for (let i = 1; i < R.length; i++) if (R[i][1] - R[i - 1][1] < dh * .52) return digits.map(() => ({ d: null, p: 0 }));
  return digits;
}
/* Anzeige suchen: dunkler rechteckiger Rand auf hellem Gehäuse, etwa 2,6-mal so breit wie hoch */
function displays(im, box, loose) { // loose: auch lückenhafte Rahmen, die Gerätenummer darüber muss den Fund dann bestätigen
  const { g, w, h, s } = gray(im, box, 1200), I = integral(g, w, h), out = [];
  for (const r of [14, 30, 60]) for (const k of [.82, .72, .6]) { const m = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = g[y * w + x] < mean(I, w, h, x, y, r) * k ? 1 : 0;
    for (const c of comps(m, w, h)) { if (c.w < 50 || c.w / c.h < (loose ? 1.6 : 2) || c.w / c.h > 3.2 || c.x0 < 2 || c.x1 > w - 3) continue;
      // Rand muss oben, links und rechts fast durchgehend da sein
      const e = [new Set, new Set, new Set, new Set], tx = c.w * .12, ty = c.h * .25; let ly = 0, ln = 0, ry = 0, rn = 0;
      for (const p of c.px) { const x = p % w, y = p / w | 0; if (y < c.y0 + ty) e[0].add(x); if (y > c.y1 - ty) e[1].add(x); if (x < c.x0 + tx) { e[2].add(y); ly += y; ln++ } if (x > c.x1 - tx) { e[3].add(y); ry += y; rn++ } }
      const q = Math.min(Math.max(e[0].size, e[1].size) / c.w, e[2].size / c.h, e[3].size / c.h); if (q < (loose ? .38 : .72)) continue;
      const yl = [...e[2]].reduce((u, v) => u + v, 0) / e[2].size, yr = [...e[3]].reduce((u, v) => u + v, 0) / e[3].size, f = { a: { x: c.x0 / s + box.x, y: yl / s + box.y }, b: { x: c.x1 / s + box.x, y: yr / s + box.y }, q };
      if (!out.some(o => Math.abs(o.a.x - f.a.x) + Math.abs(o.b.x - f.b.x) < c.w / s * .03)) out.push(f) } }
  return out.sort((p, q) => q.q - p.q).slice(0, loose ? 9 : 5);
}
function readLcd(im, { frame, manual, auto }) {
  let top = manual ? lcdVote(im, frame) : null; const take = L => { for (const f of L) { const r = lcdVote(im, f); if (!top || r.score > top.score) top = r; if (top.score > .85) return } };
  if (manual && top.score > .85) return top;
  const len = Math.hypot(frame.b.x - frame.a.x, frame.b.y - frame.a.y), x = Math.max(0, frame.a.x - len * .5 | 0), y = Math.max(0, (frame.a.y + frame.b.y) / 2 - len * .6 | 0);
  if (!auto) take(displays(im, { x, y, w: Math.min(im.width - x, len * 2 | 0), h: Math.min(im.height - y, len * 1.2 | 0) }));
  if (!top?.digits.length && !manual) take(displays(im, { x: 0, y: 0, w: im.width, h: im.height }));
  if (!top?.digits.length && !auto && !manual) take([frame]);
  return top || { ...frame, digits: [], score: 0, why: 'leer' };
}
/* Feste Plätze der Ziffern (Heizkostenverteiler mit vier Stellen, rechtsbündig): misst nur die Mitte
   jedes Segments und sucht das Ziffernmuster, das am besten passt. Verträgt Fusseln und Spiegelungen. */
const PAT = [0x77, 0x24, 0x5d, 0x6d, 0x2e, 0x6b, 0x7b, 0x25, 0x7f, 0x6f]; // 0 bis 9
const BOX = [[.3, .7, 0, .13], [0, .22, .15, .38], [.78, 1, .15, .38], [.3, .7, .44, .56], [0, .22, .62, .85], [.78, 1, .62, .85], [.3, .7, .87, 1], [.32, .68, .2, .36], [.32, .68, .64, .8]];
function lcdSlots(im, f) {
  const { rel, ww, hh } = lcdRaster(im, f.a, f.b), I = integral(rel, ww, hh), q = ww + 1; let best = null;
  const avg = (x0, x1, y0, y1) => { x0 = Math.round(x0); x1 = Math.max(x0 + 1, Math.round(x1)); y0 = Math.round(y0); y1 = Math.max(y0 + 1, Math.round(y1)); if (x0 < 0 || x1 > ww || y0 < 0 || y1 > hh) return 0; return (I[y1 * q + x1] - I[y0 * q + x1] - I[y1 * q + x0] + I[y0 * q + x0]) / ((x1 - x0) * (y1 - y0)) };
  for (const h of [58, 62]) for (const w of [22, 25]) for (let top = 8; top <= 22; top += 2) for (let cx = 216; cx <= 232; cx += 2) for (const pitch of [35, 37]) for (const sl of [0, 3]) {
    const V = [3, 2, 1, 0].map(k => { const x = cx - pitch * k - w / 2; return BOX.map(b => { const o = sl * (.5 - (b[2] + b[3]) / 2); return avg(x + b[0] * w + o, x + b[1] * w + o, top + b[2] * h, top + b[3] * h) }) });
    const on = V.flatMap(v => v.slice(0, 7)).sort((a, b) => b - a), mu = (on[1] + on[2]) / 2; if (mu < .12) continue;
    let cost = 0, started = false, ok = true; const D = [];
    for (const v of V) { const n = v.map(x => Math.min(1, x / mu)), hole = (n[7] ** 2 + n[8] ** 2) * .5, c = PAT.map(p => n.slice(0, 7).reduce((s, x, i) => s + (x - (p >> i & 1)) ** 2, 0) + hole), blank = n.reduce((s, x) => s + x * x, 0), o = c.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
      if (!started && blank < o[0][0]) { cost += blank; continue } started = true; cost += o[0][0]; D.push({ d: String(o[0][1]), c: o[0][0], gap: o[1][0] - o[0][0] }) }
    if (!D.length) continue; if (!best || cost < best.cost) best = { cost, D, mu } }
  if (!best || best.cost > 3.4 || best.D.some(d => d.c > 1.6)) return null;
  return best.D.map(d => ({ d: d.d, p: Math.max(.45, Math.min(.96, .5 + d.gap * .55 - Math.max(0, d.c - .7) * .25)), c: d.c, gap: d.gap }));
}
/* Mehrere Drehungen und Schwellen lesen und abstimmen lassen */
function lcdVote(im, frame, fast) {
  const v = lcdLines(im, frame, fast), s = lcdSlots(im, frame), k = lcdMark(im, frame), due = k ? k === 'A' : (v.mark?.A || 0) > (v.mark?.['2'] || 0); if (!s) return { ...v, due };
  // Zwei unabhängige Lesungen vergleichen: nur bei gleichem Ergebnis gilt der Wert als sicher
  const t = s.map(d => d.d).join(''), same = t === v.digits.map(d => d.d).join(''), ps = Math.min(...s.map(d => d.p)), pick = !same && v.score > ps ? v.digits : s;
  const digits = pick.map((d, i) => ({ d: d.d, p: t === '1' ? Math.min(.6, d.p) : same ? Math.max(.92, d.p, v.digits[i].p) : Math.min(.8, d.p) }));
  return { ...v, digits, score: Math.min(...digits.map(d => d.p)), due, why: '' };
}
/* Kleine Kennung links: A = alter Stichtagswert, 2 = aktueller Wert, null = nicht erkennbar */
function lcdMark(im, f) {
  const { rel, ww, hh } = lcdRaster(im, f.a, f.b), I = integral(rel, ww, hh), q = ww + 1, res = {};
  const avg = (x0, x1, y0, y1) => { x0 = Math.round(x0); x1 = Math.max(x0 + 1, Math.round(x1)); y0 = Math.round(y0); y1 = Math.max(y0 + 1, Math.round(y1)); return x0 < 0 ? 0 : (I[y1 * q + x1] - I[y0 * q + x1] - I[y1 * q + x0] + I[y0 * q + x0]) / ((x1 - x0) * (y1 - y0)) };
  for (const h of [33, 37]) for (const w of [14, 17]) for (let top = 30; top <= 48; top += 2) for (let cx = 18; cx <= 36; cx++) { const v = BOX.map(b => avg(cx - w / 2 + b[0] * w, cx - w / 2 + b[1] * w, top + b[2] * h, top + b[3] * h)), o = v.slice(0, 7).sort((a, b) => b - a), mu = (o[1] + o[2]) / 2; if (mu < .07) continue;
    const n = v.map(x => Math.min(1.2, x / mu)); for (const [k, p] of [['A', 0x3f], ['2', 0x5d]]) { const c = n.slice(0, 7).reduce((s, x, i) => s + (x - (p >> i & 1)) ** 2, 0) + (n[7] ** 2 + n[8] ** 2) * .5; if (!(res[k] < c)) res[k] = c } }
  if (f.dbg) console.log(res); const d = res['2'] - res.A; return Math.min(res.A ?? 9, res['2'] ?? 9) > 1.6 || !(Math.abs(d) > .15) ? null : d > 0 ? 'A' : '2';
}
function lcdLines(im, frame, fast) {
  const { a, b } = frame, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, all = [], mark = {}; let seen = 0;
  for (const deg of fast ? [0, -2, 2] : [0, -1.5, 1.5, -3, 3, -4.5, 4.5, -6, 6]) { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), t = p => ({ x: cx + (p.x - cx) * c - (p.y - cy) * s, y: cy + (p.x - cx) * s + (p.y - cy) * c });
    for (const { d, s } of lcdTry(im, t(a), t(b), [.5, .36, .64])) { if (d.length) { seen++; if (d.every(q => q.d != null && q.d !== 'A')) all.push(d) } if (s.length) { const k = s[0].d ?? '?'; mark[k] = (mark[k] || 0) + 1 } } }
  if (!all.length) return { a, b, digits: [], score: 0, mark, why: seen > 8 ? 'unklar' : 'leer' };
  const votes = {}; for (const d of all) { const k = d.map(q => q.d).join(''); (votes[k] ??= []).push(d) }
  const [k, win] = Object.entries(votes).sort((p, q) => q[1].length - p[1].length)[0], n = k.length;
  if (win.length < 2) return { a, b, digits: [], score: 0, mark, why: 'unklar' };
  // Sicherheit je Ziffer: Anteil der Lesungen, die dort dasselbe sehen
  const digits = [...k].map((c, i) => ({ d: c, p: Math.min(.97, all.filter(d => d[d.length - n + i]?.d === c && d.length === n).length / all.length * Math.min(1, .55 + win.length * .12)) }));
  if (k === '1') digits[0].p = Math.min(.6, digits[0].p); // ein einzelner Strich kann auch eine Spiegelung sein
  const score = Math.min(...digits.map(d => d.p)); if (score < .42) return { a, b, digits: [], score: 0, mark, why: 'unklar' };
  return { a, b, digits, score, due: (mark.A || 0) > (mark['2'] || 0), mark, why: '' };
}
const LCD = .4; // Höhe zu Breite des Rahmens

/* ---------- Gerätenummer: gedruckte Ziffern über Anzeige oder Zählwerk ----------
   Eigenes kleines Netz für eine Textzeile (32 x 256), gelernt nur an künstlich erzeugten Bildern. */
const NC = [1, 12, 24, 24, 48, 48, 64, 64], NP = [2, 2, 0, 1, 0, 1, 0]; let nrNet = null; // 2: halbiert Höhe und Breite, 1: nur Höhe
function loadNr(buf) {
  const u = new Uint16Array(buf), all = new Float32Array(u.length); for (let i = 0; i < u.length; i++) all[i] = half(u[i]);
  let p = 0; const take = n => all.subarray(p, p += n), c = []; for (let i = 0; i < 7; i++) c.push([take(9 * NC[i] * NC[i + 1]), take(NC[i + 1])]);
  const w = take(128 * 11), b = take(11); if (p !== all.length) throw Error('Modell beschädigt'); nrNet = { c, w, b };
}
function poolH(x, h, w, c) { const y = new Float32Array((h >> 1) * w * c), q = w * c; for (let r = 0; r < h >> 1; r++) for (let i = 0; i < q; i++) y[r * q + i] = Math.max(x[2 * r * q + i], x[(2 * r + 1) * q + i]); return y }
/* Liest eine Zeile: Ziffern mit Sicherheit und Lage (0 bis 1) */
function nrLine(x) {
  let h = 32, w = 256; for (let i = 0; i < 7; i++) { x = conv(x, h, w, NC[i], NC[i + 1], ...nrNet.c[i]); if (NP[i] === 2) { x = pool(x, h, w, NC[i + 1]); h >>= 1; w >>= 1 } else if (NP[i]) { x = poolH(x, h, w, NC[i + 1]); h >>= 1 } }
  const out = []; let last = 0;
  for (let t = 0; t < 64; t++) { const o = Array.from(nrNet.b); for (let r = 0; r < 2; r++) for (let k = 0; k < 64; k++) { const v = x[(r * 64 + t) * 64 + k]; if (v) for (let j = 0, q = (r * 64 + k) * 11; j < 11; j++) o[j] += v * nrNet.w[q + j] }
    const m = Math.max(...o), e = o.map(v => Math.exp(v - m)), s = e.reduce((a, b) => a + b), j = e.indexOf(1); if (j && j === last) { const d = out.at(-1); d.p = Math.max(d.p, 1 / s) } else if (j) out.push({ d: j - 1, p: 1 / s, x: t / 64 }); last = j }
  return out;
}
/* Streifen parallel zum Rahmen a-b, v = Abstand der Zeilenmitte in Rahmenlängen (negativ: darüber) */
function strip(im, a, b, v, tilt = 0, zoom = 1) {
  const L = Math.hypot(b.x - a.x, b.y - a.y), w0 = Math.atan2(b.y - a.y, b.x - a.x), w = w0 + tilt, k = 1.25 * zoom * L / 256, cx = (a.x + b.x) / 2 - Math.sin(w0) * v * L, cy = (a.y + b.y) / 2 + Math.cos(w0) * v * L, c = Math.cos(w), s = Math.sin(w), q = Math.max(1, Math.min(3, Math.round(k))), g = new Float32Array(8192), t = new Float32Array(3); let m = 0, z = 0;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 256; x++) { let o = 0; for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const X = (x + (i + .5) / q - 128) * k, Y = (y + (j + .5) / q - 16) * k; sample(im, cx + c * X - s * Y - .5, cy + s * X + c * Y - .5, t, 0); o += t[0] * .11 + t[1] * .59 + t[2] * .3 } m += g[y * 256 + x] = o / q / q }
  m /= 8192; for (const e of g) z += (e - m) ** 2; z = Math.sqrt(z / 8192) + .02; for (let i = 0; i < 8192; i++) g[i] = (g[i] - m) / z; return g;
}
/* Sucht über dem Rahmen eine Zeile mit 8 bis 10 Ziffern. Mehrere Lagen müssen dasselbe ergeben. */
function readNr(im, { a, b }, lcd) {
  const votes = {}; let n = 0; const go = (v, t, z) => { const D = nrLine(strip(im, a, b, v, t, z)); if (D.length < 8 || D.length > 10) return 0; const p = D.map(d => d.p), s = p.reduce((x, y) => x + y, 0) / p.length * Math.min(...p), k = D.map(d => d.d).join(''); n++; const e = votes[k] ??= { s: 0, n: 0, D, top: 0 }; e.s += s; e.n++; if (s > e.top) { e.top = s; e.D = D; e.at = [v, t, z] } return s };
  const from = lcd ? -.25 : -.29, to = lcd ? -.52 : -.5; for (let v = from; v >= to; v -= .03) go(v, 0, 1);
  const lead = () => Object.values(votes).sort((x, y) => y.s - x.s)[0]; let e = lead();
  if (!e) { for (let v = from; v >= to; v -= .06) for (const t of [-.05, .05]) go(v, t, 1); e = lead() } if (!e) return null;
  for (const [dv, t, z] of [[0, .025, 1], [0, -.025, 1], [.01, 0, .92], [-.01, 0, .92], [0, 0, 1.1], [.015, .02, 1.05], [-.015, -.02, .96]]) go(e.at[0] + dv, e.at[1] + t, z);
  // Am Rand fehlt leicht eine Ziffer: verkürzte Lesungen zählen für die vollständige
  for (const [k, e] of Object.entries(votes)) for (const [q, f] of Object.entries(votes)) if (votes[k] && q.length === 9 && k.length === 8 && q.includes(k) && f.s > e.s * .2) { f.s += e.s * .8; f.n += e.n; delete votes[k] }
  const [t, w] = Object.entries(votes).sort((x, y) => y[1].s - x[1].s)[0], sum = Object.values(votes).reduce((x, y) => x + y.s, 0);
  return { t, p: w.s / sum * Math.min(1, .5 + w.n * .1) * Math.min(1, .3 + w.top) * (t.length === 9 ? 1 : .75), n: w.n };
}
/* Metrologie-Kennzeichnung, zum Beispiel CE [M21] 0102: Jahr der Eichung. Nur Zeilen, die mit einem plausiblen Jahr beginnen. */
function readYear(im, { a, b }, now) {
  const dx = (b.x - a.x) * .08, dy = (b.y - a.y) * .08, A = { x: a.x + dx, y: a.y + dy }, B = { x: b.x + dx, y: b.y + dy }, W = {}; let sum = 0;
  for (let v = -.18; v >= -.3; v -= .015) for (const z of [1, .9]) { const D = nrLine(strip(im, A, B, v, 0, z)); if (D.length < 3 || D.length > 7 || D[0].p < .7 || D[1].p < .7) continue; const y = 2000 + D[0].d * 10 + D[1].d; if (y > now || y < now - 12 || y === 2020 && D.length < 6) continue; /* „20..“ kann auch eine Jahreszahl sein */ const s = D.length > 3 ? 2 : 1; W[y] = (W[y] || 0) + s; sum += s }
  const [y, n] = Object.entries(W).sort((p, q) => q[1] - p[1])[0] || []; return n >= 3 && n / sum > .6 ? +y : null;
}
/* Kalt oder warm: blaue oder rote Flächen rund um das Zählwerk */
function tone(im, { a, b }) {
  const L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, t = new Float32Array(3); let B = 0, R = 0, N = 0;
  for (let v = -.5; v < .25; v += .015) for (let u = -.75; u < .95; u += .015) { if (Math.abs(v) < .13 && u > -.68 && u < .62 || v > .1 && u < .62) continue; const X = cx + (ux * u - uy * v) * L, Y = cy + (uy * u + ux * v) * L; if (X < 0 || Y < 0 || X >= im.width || Y >= im.height) continue; sample(im, X, Y, t, 0); const [bl, gr, rd] = t, mx = Math.max(bl, gr, rd), mn = Math.min(bl, gr, rd); N++; if (mx < .2 || mx - mn < mx * .45) continue; if (bl === mx && rd < bl * .6) B++; else if (rd === mx && gr < rd * .4 && bl < rd * .5) R++ }
  B /= N || 1; R /= N || 1; return Math.max(B, R) < .008 ? { kind: null, B, R } : { kind: B > R ? 'kw' : 'ww', B, R };
}
/* Was ist auf dem Foto? Art, Gerätenummer und Lage der Anzeige */
function identify(im, o) { const r = whatIs(im, o); if (r.lcd === false && r.at) r.year = readYear(im, r.at, o.now || new Date().getFullYear()); return r }
function whatIs(im, { frame, n = 8, dec = 3, lcd, at }) {
  if (at) { const nr = readNr(im, at, lcd); return { lcd, nr, at, kind: lcd ? 'hz' : tone(im, at).kind } }
  let best = null; const D = lcd === false ? [] : displays(im, { x: 0, y: 0, w: im.width, h: im.height }, true); let wet = false;
  for (const f of D) { const nr = readNr(im, f, true); if (nr && (!best || nr.p > best.nr.p)) best = { lcd: true, nr, kind: 'hz', at: f }; if (nr?.p > .8) { wet = !!tone(im, f).kind; if (!wet) return best; break } }
  if (lcd !== true) { const r = readRoll(im, { n, dec }); if (r && r.score > .8 && r.digits.filter(d => d.d == null).length < 3) { const q = { a: r.a, b: r.b }, nr = readNr(im, q, false); if (!best || wet || !nr || nr.p >= best.nr.p) return { lcd: false, nr, kind: tone(im, q).kind, at: q } } }
  if (!best && D[0]?.q > .72) best = { lcd: true, nr: null, kind: 'hz', at: D[0] };
  if (!best && lcd !== false) for (const w of [.3, .22, .42]) { const f = frame || { a: { x: im.width * (.5 - w / 2), y: im.height / 2 }, b: { x: im.width * (.5 + w / 2), y: im.height / 2 } }, nr = readNr(im, f, true); if (nr?.p > .8) return { lcd: true, nr, kind: 'hz' }; if (frame) break }
  return best || { lcd: null, nr: null, kind: null };
}

/* Ein Bild aus dem laufenden Kamerabild: schnell statt gründlich, die Sicherheit kommt aus mehreren Bildern.
   lcd: bekannt oder undefined, at: Lage im vorigen Bild, want: {nr, year} */
function scan(im, { lcd, n = 8, dec = 3, at, want = {}, now, turn = 0, ms = 900, strict }) { // turn: solange die Art offen ist, abwechselnd nach Anzeige und Zählwerk suchen
  DL = performance.now() + ms; try { let nr = null; const box = { x: 0, y: 0, w: im.width, h: im.height };
    if (lcd === true || lcd == null && turn % 2 === 0) { const D = displays(im, box, true).slice(0, strict === 2 ? 6 : 3); let top = null;
      for (const f of D) { let q = null; if (strict === 1 && !lcdMark(im, f)) continue; if (lcd !== true || strict) { q = readNr(im, f, true); if (!q || q.p < .6 || tone(im, f).kind) continue } const mark = lcdMark(im, f), r = lcdVote(im, f, true), w = r.score + (mark ? .5 : 0); if (!top || w > top.w) top = { r, f, q, mark, w }; if (w > 1.35) break }
      if (top?.mark && !top.r.digits.length) top.r = lcdVote(im, top.f);
      if (top) { nr = top.q || (want.nr ? readNr(im, top.f, true) : null); return { lcd: true, sure: lcd === true || nr?.p > .8, kind: 'hz', at: { a: top.f.a, b: top.f.b }, digits: top.r.digits, score: top.r.score, mark: top.mark, nr } } return { lcd: null } }
    let r = at ? climb(im, readAt(im, at.a, at.b, n), n, 8) : null; if (!r || r.score < .9) r = readRoll(im, { n, dec, frame: at }); if (!r || r.score < .8) return { lcd: null };
    const q = { a: r.a, b: r.b }; return { lcd: false, sure: lcd === false || r.score > .93, kind: tone(im, q).kind, at: q, digits: r.digits, score: r.score, mark: null, nr: want.nr ? readNr(im, q, false) : null, year: want.year ? readYear(im, q, now || new Date().getFullYear()) : null }
  } finally { DL = Infinity } }
/* ---------- Gedreht eingebaute Geräte ---------- */
/* Bild drehen, sodass ein um deg (im Uhrzeigersinn) gedrehtes Gerät aufrecht steht */
function turn(im, deg) {
  const w = deg * Math.PI / 180, c = Math.cos(w), s = Math.sin(w), W0 = im.width, H0 = im.height, d = im.data, W = Math.round(Math.abs(W0 * c) + Math.abs(H0 * s)), H = Math.round(Math.abs(W0 * s) + Math.abs(H0 * c)), o = new Uint8Array(W * H * 4), t = [0, 0, 0];
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { const u = x - W / 2 + .5, v = y - H / 2 + .5, X = c * u - s * v + W0 / 2 - .5, Y = s * u + c * v + H0 / 2 - .5; if (X < 0 || Y < 0 || X > W0 - 1 || Y > H0 - 1) continue;
    const a = X | 0, b = Y | 0, e = X - a, f = Y - b, p = (b * W0 + a) * 4, r = a + 1 < W0 ? 4 : 0, q = b + 1 < H0 ? W0 * 4 : 0; for (let k = 0; k < 3; k++) o[i + k] = (d[p + k] * (1 - e) + d[p + r + k] * e) * (1 - f) + (d[p + q + k] * (1 - e) + d[p + q + r + k] * e) * f; o[i + 3] = 255 }
  return { data: o, width: W, height: H };
}
/* Dunkle Bilder aufhellen */
function lift(im) { const d = im.data, h = new Uint32Array(256); let n = 0; for (let i = 0; i < d.length; i += 164) { h[Math.max(d[i], d[i + 1], d[i + 2])]++; n++ } let t = 0, v = 255; while (v > 0 && (t += h[v]) < n * .03) v--; if (v > 130 || v < 8) return im; const k = Math.min(5, 210 / v), L = new Uint8Array(256).map((_, i) => Math.min(255, i * k)), o = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) o[i] = (i & 3) === 3 ? 255 : L[d[i]]; return { data: o, width: im.width, height: im.height } }
/* Steht das Rollenzählwerk richtig herum? Rote Nachkommastellen gehören nach rechts, Nullen nach links */
function upside(im, r) { const D = r.digits, n = D.length; if (r.lcd || n < 6) return 0; const { a, b } = r.at, q = i => reds(im, a, b, n, i), l = Math.min(q(0), q(1), q(2)), e = Math.min(q(n - 1), q(n - 2), q(n - 3)), z = L => { let c = 0; while (c < 3 && L[c].d === 0) c++; return c };
  return (e > .3 && l < e * .45 ? .2 : l > .3 && e < l * .45 ? -.2 : 0) + .02 * (z(D) - z([...D].reverse())) }
const TURNS = [90, 270, 180, 30, 330, 90, 270, 60, 300, 90, 270, 120, 240, 150, 210], fits = r => r && r.lcd != null && r.digits?.length > 0 && (!r.lcd || !!r.mark || r.nr?.p > .6) && r.digits.every(d => d.d != null);
/* Sucht die Drehung: zuerst aufrecht wie bisher, sonst weiter ab Nummer i. Sicher ist die Richtung, wenn an der erwarteten Stelle die Gerätenummer steht.
   Ohne Nummer (weak) entscheidet der Aufrufer erst nach mehreren Bildern. */
function find(im, { i = 0, ms = 500, ...o }) {
  const t0 = performance.now(), still = o.turn == null, L = still ? [...new Set(TURNS)] : TURNS, // still: Einzelfoto
    look = (deg, tn = o.turn) => { const g = deg ? turn(im, deg) : im, r = scan(g, { ...o, turn: tn, at: null, want: { nr: true, year: o.want?.year }, ms: 1500, strict: deg ? still ? 2 : 1 : 0 }); if (fits(r)) r.up = r.score + upside(g, r); return r };
  const res = (r, deg, lock) => { const { a, b } = r.at, off = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; return { r, lock, weak: !lock, rot: deg ? Math.round(deg + off + 360) % 360 : 0 } }, ok = r => r.nr && r.nr.p >= .6;
  let r0, weak = null; for (const tn of o.lcd == null && o.turn == null ? [0, 1] : [o.turn]) { r0 = look(0, tn); if (fits(r0)) { weak = res(r0, 0, ok(r0)); if (weak.lock) return weak; const q = look(180, tn); if (fits(q) && (q.nr || !r0.nr && q.up > r0.up + .02)) { const e = res(q, 180, ok(q)); if (e.lock) return { ...e, i }; if (q.nr || !r0.nr) weak = e } } }
  if (weak && !still) return { ...weak, i }; // auf der Seite liegend passt nie etwas, also gilt aufrecht oder kopfstehend
  // Ein Fund ohne Nummer wird mit genauer Drehung wiederholt und mit dem Kopfstand verglichen
  const test = (deg, tn) => { const r = look(deg, tn); if (!fits(r)) return null; if (ok(r)) return res(r, deg, true); let k = res(r, deg, false); if (r.nr) return k;
    const op = look((deg + 180) % 360, tn); if (fits(op) && (op.nr || op.up > r.up)) k = res(op, (deg + 180) % 360, ok(op)); if (k.lock) return k; if (Math.abs(k.rot - deg) % 180 > 4) { const x = look(k.rot, tn); if (fits(x) && ok(x)) return res(x, k.rot, true) } return k };
  const add = k => { if (k && (!weak || +!!k.r.nr > +!!weak.r.nr || !weak.r.nr === !k.r.nr && k.r.up > weak.r.up + .05)) weak = k };
  if (still) for (const tn of o.lcd == null ? [1, 0] : [0]) for (const deg of L) { if (performance.now() - t0 > ms) break; const k = test(deg, tn); if (k?.lock) return k; add(k) }
  else for (let n = 0; n < L.length; n++) { if (n && performance.now() - t0 > ms) break; const deg = L[i]; i = (i + 1) % L.length; for (const tn of o.lcd == null ? [1, 0] : [0]) { const k = test(deg, tn); if (k?.lock) return { ...k, i }; add(k) } }
  return { r: weak?.r || r0, ...weak, i };
}
root.Reader = { find, turn, lift, scan, readYear, loadNr, readNr, nrLine, tone, identify, lcdMark, lcdSlots, displays, loadModel, readRoll, readLcd, LCD };
if (typeof WorkerGlobalScope !== 'undefined') {
  const ready = fetch('model.bin').then(r => { if (!r.ok) throw Error('Modell fehlt'); return r.arrayBuffer() }).then(loadModel);
  let nrReady; const nrLoad = () => nrReady ??= fetch('nummer.bin').then(r => { if (!r.ok) throw Error('Modell fehlt'); return r.arrayBuffer() }).then(loadNr).catch(e => { nrReady = null; throw e });
  onmessage = async e => { const { id, im: raw, lcd, nr, live, seek, ...o } = e.data, im = lift(raw); try { if (seek) { await nrLoad(); if (lcd !== true) await ready; postMessage({ id, r: find(im, { lcd, ...o }) }); return } if (live) { await nrLoad(); if (lcd !== true) await ready; postMessage({ id, r: scan(im, { lcd, ...o }) }); return } if (nr) { await nrLoad(); if (lcd !== true) await ready; postMessage({ id, r: identify(im, { lcd, ...o }) }); return } if (!lcd) await ready; postMessage({ id, r: lcd ? readLcd(im, o) : readRoll(im, o) }) } catch (x) { postMessage({ id, err: String(x.message || x) }) } };
}
if (typeof module !== 'undefined') module.exports = root.Reader;
})(typeof self !== 'undefined' ? self : globalThis);
