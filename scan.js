/* Sammelt Lesungen aus dem laufenden Kamerabild und bestätigt einen Wert erst, wenn mehrere Bilder übereinstimmen.
   Ohne Bezug zur Oberfläche, damit es getrennt geprüft werden kann. */
(function (root) {
'use strict';
/* known(text) = true, wenn die Gerätenummer schon einem Zähler gehört */
function tracker(known = () => false) {
  const T = { lcd: undefined, kind: null, n: 0, nr: null, year: null, cur: null, old: null }, N = {}, P = {}, Y = {}, V = { cur: [], old: [] }, KN = {};
  const lead = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
  /* Letzte Rolle dreht sich oft gerade: sie wird für sich ausgezählt */
  function settle(L, roll) { const G = {}; for (const f of L) (G[roll ? f.t.slice(0, -1) : f.t] ??= []).push(f); const [k, g] = Object.entries(G).sort((a, b) => b[1].length - a[1].length)[0] || []; if (!g) return null;
    const share = g.length / L.length, good = g.filter(f => f.p >= .9).length, sure = g.length >= 3 && good >= 2 && share >= .7; if (!sure && !(g.length >= 6 && share >= .8)) return null;
    let t = k; if (roll) { const Z = {}; for (const f of g) Z[f.t.at(-1)] = (Z[f.t.at(-1)] || 0) + 1; t += lead(Z)[0] }
    const best = g.filter(f => f.t === t).sort((a, b) => b.q - a.q)[0], digits = best.digits.map((d, i) => { const p = g.map(f => f.digits[i].p); const firm = !roll || i < t.length - 1 || g.filter(f => f.t === t).length / g.length >= .7; return { d: d.d, p: sure && firm ? Math.max(.92, d.p) : Math.min(.85, Math.max(...p)) } });
    return { t, sure, digits, at: best.at, pic: best.pic } }
  /* r = Ergebnis von Reader.scan, pic = Bild dazu. Liefert den aktuellen Stand der Dinge */
  function add(r, pic) { T.n++; if (!r || r.lcd == null) return T; if (T.lcd === undefined && r.sure) T.lcd = r.lcd; if (T.lcd !== undefined && r.lcd !== T.lcd) return T;
    if (r.kind) { KN[r.kind] = (KN[r.kind] || 0) + 1; T.kind = lead(KN)[0] }
    if (r.nr && !T.nr) { const k = r.nr.t, own = known(k); P[k] = Math.max(P[k] || 0, r.nr.p); if (own || r.nr.p > .6) { N[k] = (N[k] || 0) + (own ? 1.5 : r.nr.p > .8 ? 1 : .6); if (N[k] >= 2 && N[k] / Object.values(N).reduce((a, b) => a + b) > .6) { T.nr = k; T.nrp = own ? 1 : P[k] } } }
    if (r.year && !T.year) { Y[r.year] = (Y[r.year] || 0) + 1; if (Y[r.year] >= 2) T.year = r.year }
    const D = r.digits || []; if (!D.length || D.some(d => d.d == null) || r.lcd && !r.mark) return T; const key = r.lcd && r.mark === 'A' ? 'old' : 'cur', L = V[key];
    L.push({ t: D.map(d => d.d).join(''), p: Math.min(...(r.lcd ? D : D.slice(0, -1)).map(d => d.p)), q: r.score, digits: D, at: r.at, pic }); if (L.length > 14) L.shift();
    for (const k of ['cur', 'old']) { // nur das beste Bild je Lesung behalten, spart Speicher
      const B = {}; for (const f of V[k]) if (f.pic) { const b = B[f.t]; if (!b || f.q > b.q) { if (b) b.pic = null; B[f.t] = f } else f.pic = null } }
    T[key] = settle(L, !r.lcd) || T[key]; if (T[key] && T.lcd === undefined) T.lcd = r.lcd; return T }
  return { T, add };
}
root.Scan = { tracker };
if (typeof module !== 'undefined') module.exports = root.Scan;
})(typeof self !== 'undefined' ? self : globalThis);
