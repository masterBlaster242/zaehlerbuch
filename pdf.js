/* Kleiner PDF-Schreiber für das Ableseprotokoll. Text in Helvetica, Bilder als JPEG. Ohne fremde Dienste. */
(function (root) {
'use strict';
const CP = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '\u00a0': 32, '\u202f': 32 };
// Zeichenbreiten der Helvetica ab Leerzeichen, in Tausendstel der Schriftgröße
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const code = c => { const n = c.codePointAt(0); return CP[c] ?? (n >= 32 && n < 127 || n >= 160 && n < 256 ? n : 63) }, bytes = t => [...String(t).normalize('NFC')].map(code);
const width = (t, s, bold) => bytes(t).reduce((w, c) => w + (HW[c - 32] ?? (c >= 192 && c <= 220 ? 722 : 556)), 0) * s / 1000 * (bold ? 1.07 : 1);
function wrap(t, w, s, bold) { const out = []; let l = ''; for (let q of String(t).split(/\s+/)) { while (width(q, s, bold) > w && q.length > 1) { let n = q.length - 1; while (n > 1 && width(q.slice(0, n), s, bold) > w) n--; if (l) out.push(l); l = ''; out.push(q.slice(0, n)); q = q.slice(n) } const k = l ? l + ' ' + q : q; if (width(k, s, bold) > w) { out.push(l); l = q } else l = k } if (l) out.push(l); return out }
/* rows: [{cells: [[Zeilen], [Zeilen], [Zeilen]], img: [{jpeg: Uint8Array, w, h}]}], Maße in Punkt, A4 hoch */
function protocol({ title, sub, head, rows }) {
  const W = 595, H = 842, X = [40, 108, 268, 398], CW = [62, 152, 122, 157], S = 10, LH = 13.5, pages = [], imgs = []; let c, y;
  const hex = t => '<' + bytes(t).map(b => b.toString(16).padStart(2, '0')).join('') + '>', text = (t, x, yy, s, b) => c.push(`BT /${b ? 'B' : 'F'} ${s} Tf ${x} ${yy.toFixed(1)} Td ${hex(t)} Tj ET`), line = (yy, g) => c.push(`${g} G .6 w 40 ${yy.toFixed(1)} m 555 ${yy.toFixed(1)} l S`);
  const page = () => { c = []; pages.push({ c, use: new Set }); y = H - 46; if (pages.length === 1) { text(title, 40, y - 8, 20, 1); text(sub, 40, y - 27, S); y -= 52 } head.forEach((t, i) => text(t, X[i], y, S, 1)); y -= 7; line(y, 0); y -= 6 }; page();
  for (const r of rows) { const L = r.cells.map((q, i) => q.flatMap(t => wrap(t, CW[i], S))), P = r.img.map(m => { const k = Math.min(CW[3] / m.w, 92 / m.h); return { m, w: m.w * k, h: m.h * k } }), h = Math.max(...L.map(q => q.length * LH), P.reduce((a, p) => a + p.h + 4, 0), LH) + 8;
    if (y - h < 44) page(); L.forEach((q, i) => q.forEach((t, n) => text(t, X[i], y - 10 - n * LH, S))); let v = y; if (!P.length) text('ohne Foto', X[3], y - 10, S);
    for (const p of P) { let n = imgs.indexOf(p.m); if (n < 0) n = imgs.push(p.m) - 1; pages.at(-1).use.add(n); c.push(`q ${p.w.toFixed(1)} 0 0 ${p.h.toFixed(1)} ${X[3]} ${(v - p.h).toFixed(1)} cm /I${n} Do Q`); v -= p.h + 4 } y -= h; line(y + 2, .75); y -= 5 }
  pages.forEach((p, i) => { c = p.c; text(`Seite ${i + 1} von ${pages.length}`, 495, 26, 8) });
  // 1 Katalog, 2 Seitenbaum, 3 und 4 Schriften, dann Bilder, dann Seite und Inhalt im Wechsel
  const enc = new TextEncoder, out = [], pos = []; let at = 0; const put = b => { const u = typeof b === 'string' ? Uint8Array.from(b, q => q.charCodeAt(0)) : b; out.push(u); at += u.length }, obj = (n, d, s) => { pos[n] = at; put(`${n} 0 obj\n${d}\n`); if (s) { put('stream\n'); put(s); put('\nendstream\n') } put('endobj\n') }, pg = i => 5 + imgs.length + i * 2;
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'); obj(1, '<</Type/Catalog/Pages 2 0 R/Lang(de-DE)>>'); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => pg(i) + ' 0 R').join(' ')}]>>`);
  obj(3, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'); obj(4, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
  imgs.forEach((m, i) => obj(5 + i, `<</Type/XObject/Subtype/Image/Width ${m.w}/Height ${m.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${m.jpeg.length}>>`, m.jpeg));
  pages.forEach((p, i) => { const s = enc.encode(p.c.join('\n')); obj(pg(i), `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F 3 0 R/B 4 0 R>>/XObject<<${[...p.use].map(n => `/I${n} ${5 + n} 0 R`).join('')}>>>>/Contents ${pg(i) + 1} 0 R>>`); obj(pg(i) + 1, `<</Length ${s.length}>>`, s) });
  const x = at, n = pos.length; put(`xref\n0 ${n}\n0000000000 65535 f \n${pos.slice(1).map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${n}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`); return new Blob(out, { type: 'application/pdf' });
}
root.Pdf = { protocol };
})(self);
