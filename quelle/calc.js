/* Rechenregeln. Ohne Bezug zur Oberfläche, damit sie getrennt geprüft werden können. */
(function (root) {
'use strict';
const day = (y, m, d) => Date.UTC(y, m - 1, d) / 864e5, pd = s => day(...s.split('-').map(Number)), yOf = d => new Date(d * 864e5).getUTCFullYear(), iso = d => new Date(d * 864e5).toISOString().slice(0, 10);
// Übliche Gradtagzahlen in Promille je Monat
const GT = [170, 150, 130, 80, 40, 40 / 3, 40 / 3, 40 / 3, 30, 80, 120, 160];
/* S = {meters, years, set, entries:[{m, date, v, swap:{end,start}}]} */
function make(S) {
  const of = m => S.entries.filter(e => e.m === m.id).sort((a, b) => a.date < b.date ? -1 : 1);
  // Punkte mit fortlaufendem Verbrauch; Heizkostenverteiler beginnen am 1.1. bei null
  function pts(m, y) { const hz = m.kind === 'hz', a = day(y - 1, 12, 31), b = day(y, 12, 31); let c = 0, prev = hz ? 0 : null, out = hz ? [{ d: a, c: 0 }] : [];
    for (const e of of(m)) { const d = pd(e.date), w = e.swap; if (hz && (d <= a || d > b)) continue; if (prev != null) c += (w ? w.end - prev + e.v - w.start : e.v - prev) * m.factor; prev = e.v; out.push({ d, c }) }
    return hz && out.length < 2 ? [] : out }
  function at(p, d) { for (let i = 0; i < p.length; i++) { if (p[i].d === d) return p[i].c; if (p[i].d > d) return i ? p[i - 1].c + (p[i].c - p[i - 1].c) * (d - p[i - 1].d) / (p[i].d - p[i - 1].d) : null } return null }
  function yearUse(m, y) { const p = pts(m, y); if (p.length < 2) return null; const s = Math.max(day(y - 1, 12, 31), p[0].d), e = Math.min(day(y, 12, 31), p.at(-1).d); return e > s ? { s, e, v: at(p, e) - at(p, s) } : null }
  function share(k, s, e) { let t = 0; for (let d = s + 1; d <= e; d++) { const D = new Date(d * 864e5), y = D.getUTCFullYear(), mo = D.getUTCMonth(); t += k === 'hz' ? GT[mo] / 1000 / new Date(Date.UTC(y, mo + 1, 0)).getUTCDate() : 1 / (day(y, 12, 31) - day(y - 1, 12, 31)) } return t }
  function annual(m, y) { const u = S.years[y]?.use?.[m.id]; if (u != null) return u; const o = yearUse(m, y); if (!o || o.e < day(y, 12, 15) || o.s > day(y, 1, 15)) return null; return o.v / share(m.kind, o.s, o.e) }
  // Vergleichswert: echte Ablesungen des Vorjahres, wenn dicht genug, sonst Jahreswert verteilt
  function ref(m, s, e) { const y = yOf(e), q = pts(m, y - 1), s1 = s - 365, e1 = e - 365, near = q.filter(p => p.d >= s1 - 45 && p.d <= e1 + 45);
    if (near.length > 1 && near.every((p, i) => !i || p.d - near[i - 1].d <= 62)) { const a = at(q, Math.max(s1, m.kind === 'hz' ? day(y - 2, 12, 31) : s1)), b = at(q, e1); if (a != null && b != null) return { v: b - a, y: y - 1, real: true } }
    for (let r = y - 1; r > y - 4; r--) { const t = annual(m, r); if (t != null) return { v: t * share(m.kind, s, e), y: r } } return null }
  const price = (k, y) => S.years[y]?.prices?.[k] ?? S.set.prices?.[k] ?? 0;
  // Auffällig: mindestens 20 % und 3 € mehr; ohne Preise zählt eine Mindestmenge
  function judge(m, u) { const p = price(m.kind, yOf(u.e)), r = ref(m, u.s, u.e), o = { ...u, m, p, cost: u.v * p, r };
    if (r) { o.diff = u.v - r.v; o.dc = o.diff * p; o.pct = r.v > 0 ? o.diff / r.v : null; o.flag = (p ? o.dc >= 3 : o.diff >= (m.kind === 'hz' ? 20 : .5)) && (o.pct == null || o.pct >= .2); o.still = u.v === 0 && u.e - u.s >= 14 && r.v > .5 && m.kind !== 'hz' } return o }
  function periods(m) { const seen = of(m).map(e => pd(e.date)), out = [];
    seen.forEach((d, i) => { const y = yOf(d), a = day(y - 1, 12, 31), p = pts(m, y); let s = seen[i - 1]; if (m.kind === 'hz') s = s == null || s < a ? a : s; if (s == null || s >= d) return; out.push({ s, e: d, v: at(p, d) - at(p, s) }) }); return out }
  const same = (m, e, d) => m.kind !== 'hz' || yOf(pd(e.date)) === yOf(d);
  const prior = (m, d) => of(m).filter(e => pd(e.date) < d && same(m, e, d)).at(-1);
  /* Prüft einen neuen Stand. swap = {end,start} bei Zählertausch */
  function check(m, date, v, swap) { const d = pd(date), p = prior(m, d), pv = p ? p.v : m.kind === 'hz' ? 0 : null; let use = pv == null ? null : v - pv, w = null;
    if (pv != null && v < pv) { const e = swap?.end, s = swap?.start ?? 0; if (e == null || isNaN(e) || isNaN(s) || e < pv || s > v) return { low: 1, p, err: e != null && e < pv ? 'Der Endstand des alten Zählers liegt unter dem letzten Stand.' : s > v ? 'Der Anfangsstand liegt über dem neuen Stand.' : 'Niedriger als der letzte Stand. Bitte prüfen, oder bei einem Zählertausch den alten Endstand eintragen.' }; w = { end: e, start: s }; use = e - pv + v - s }
    const nx = of(m).find(e => pd(e.date) > d && same(m, e, d)); if (nx && !nx.swap && v > nx.v) return { p, err: 'Höher als der spätere Stand vom ' + nx.date.split('-').reverse().join('.') + '.' };
    const s = p ? pd(p.date) : day(yOf(d) - 1, 12, 31); const lastY = m.kind === 'hz' && !p && v > 0 && d - day(yOf(d) - 1, 12, 31) <= 31 ? of(m).filter(e => yOf(pd(e.date)) === yOf(d) - 1).at(-1) : null;
    // Anfang Januar noch nicht umgesprungen: der Stand gehört ins alte Jahr
    const carry = lastY && lastY.v > 0 && v >= lastY.v && v - lastY.v <= 5 + lastY.v * .02 * (1 + day(yOf(d) - 1, 12, 31) - pd(lastY.date)) ? { date: `${yOf(d) - 1}-12-31`, last: lastY } : null;
    return { v, w, carry, low: !!w, p, u: use == null || d <= s ? null : judge(m, { s, e: d, v: use * m.factor }) } }
  /* Wert „A“ eines Heizkostenverteilers: Endstand des Vorjahres der Ablesung.
     k: new, match, higher (genauer Jahresendstand) werden gespeichert; same steht schon da; differs, low, notyet nur Hinweis */
  function oldA(m, date, a) { const y = yOf(pd(date)) - 1, d = `${y}-12-31`, L = of(m).filter(e => yOf(pd(e.date)) === y).at(-1), end = q => { const e = of(m).find(e => e.date === `${q}-12-31`); return e ? e.v : S.years[q]?.use?.[m.id] != null ? S.years[q].use[m.id] / m.factor : null }, before = end(y - 1), u = S.years[y]?.use?.[m.id], o = { y, date: d, last: L };
    if (L && a < L.v - .5) return { ...o, k: before != null && Math.abs(before - a) < .6 ? 'notyet' : 'low' };
    if (L?.date === d) return { ...o, k: Math.abs(a - L.v) < .5 ? 'same' : 'higher' };
    if (u != null) return { ...o, k: Math.abs(u / m.factor - a) < .6 ? 'match' : 'differs', use: u / m.factor }; return { ...o, k: 'new' } }
  return { oldA, of, pts, at, yearUse, share, annual, ref, price, judge, periods, prior, check };
}
function num(s, k) { s = String(s ?? '').replace(/\s/g, ''); if (!s) return null; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (k === 'hz' && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return /^\d+(\.\d+)?$/.test(s) ? +s : NaN }
/* Ziffernfolge vom Foto als Eingabetext, ? = nicht lesbar */
function fromDigits(L, dec) { let t = L.map(d => d.d ?? '?').join(''); const i = dec ? t.slice(0, -dec) : t; return (i.replace(/^0+(?=.)/, '') || '0') + (dec ? ',' + t.slice(-dec) : '') }
root.Calc = { make, num, fromDigits, day, pd, yOf, iso };
if (typeof module !== 'undefined') module.exports = root.Calc;
})(typeof self !== 'undefined' ? self : globalThis);
