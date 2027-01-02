/* Überträgt auf Wunsch die Zählerstände in ein privates GitHub-Repository. Ab Werk aus.
   Der Zugangsschlüssel liegt nur im Speicher dieses Geräts, nie in der Sicherung und nie in der Datei. */
(function (root) {
'use strict';
const API = 'https://api.github.com', FILE = 'zaehlerstaende.json', WHO = { name: 'Zählerbuch', email: 'zaehlerbuch@example.invalid' }; // weder Name noch E-Mail-Adresse im Verlauf
class Err extends Error { constructor(k) { super(k); this.k = k } }
const b64 = s => { let o = ''; for (const c of new TextEncoder().encode(s)) o += String.fromCharCode(c); return btoa(o) };
/* Alle Ablesungen mit Verlauf. Keine Fotos und keine Einstellungen. K = Arten, R = Calc.make(S)
   Heizkostenverteiler beginnen jedes Jahr bei null: verbrauch rechnet ab Jahresanfang, verbrauch_gesamt läuft über die Jahre weiter. */
function build(S, R, K) {
  const r = v => Math.round(v * 1000) / 1000, iso = d => new Date(d * 864e5).toISOString().slice(0, 10), Z = {}, L = [];
  for (const m of S.meters) { const E = R.of(m), e = E.at(-1); if (!e) continue; const hz = m.kind === 'hz', yr = q => +q.date.slice(0, 4), y = yr(e), u = R.yearUse(m, y), p = R.price(m.kind, y), P = new Map(R.periods(m).map(q => [iso(q.e), q])), l = P.get(e.date);
    const sum = hz ? [...new Set(E.map(yr))].reduce((a, q) => a + (R.pts(m, q).at(-1)?.c ?? 0), 0) : R.pts(m, y).at(-1)?.c ?? 0;
    Z[m.id] = { name: `${K[m.kind].n} ${m.name}`, art: K[m.kind].n, raum: m.name, nummer: m.serial || null, einheit: K[m.kind].u, faktor: m.factor, stand: r(e.v), datum: e.date, uhrzeit: e.t || null, notiz: e.note || null, jahr: y, verbrauch_jahr: u ? r(u.v) : null, kosten_jahr: u && p ? Math.round(u.v * p * 100) / 100 : null, verbrauch_gesamt: r(sum), verbrauch_letzte: l ? r(l.v) : null, letzte_seit: l ? iso(l.s) : null };
    E.forEach((q, i) => { const o = P.get(q.date), sw = E.slice(i + 1).find(x => x.swap); // nach einem Tausch gehört zu älteren Ablesungen die alte Nummer
      L.push({ datum: q.date, uhrzeit: q.t || null, zaehler: m.id, nummer: (sw ? sw.swap.nr : m.serial) || null, art: K[m.kind].n, raum: m.name, stand: r(q.v), verbrauch: o ? r(o.v) : null, seit: o ? iso(o.s) : null, ...(hz ? { neustart: i > 0 && yr(E[i - 1]) < yr(q) } : {}), ...(q.swap ? { tausch: { alter_endstand: q.swap.end, neuer_anfang: q.swap.start } } : {}), notiz: q.note || null }) }) }
  if (!L.length) return null; L.sort((a, b) => a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0);
  return JSON.stringify({ format: 'zaehlerstaende', version: 1, zeitzone: Intl.DateTimeFormat().resolvedOptions().timeZone, stand: L.at(-1).datum, zaehler: Z, ablesungen: L }, null, 1) + '\n' }
/* Ablaufdatum aus der Antwort, falls der Browser es lesen darf */
let exp = null;
async function call(key, path, o = {}) { let a; try { a = await fetch(API + path, { ...o, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Authorization: 'Bearer ' + key, Accept: 'application/vnd.github+json', ...(o.body ? { 'Content-Type': 'application/json' } : {}) } }) } catch { throw new Err('netz') }
  exp = /^\d{4}-\d\d-\d\d/.exec(a.headers.get('github-authentication-token-expiration') || '')?.[0] || exp; if (a.status === 401) throw new Err('key'); if (a.status === 429 || a.status === 403 && a.headers.get('x-ratelimit-remaining') === '0') throw new Err('warten'); return a }
/* Private Repositories, für die der Schlüssel gilt */
async function repos(key) { const a = await call(key, '/user/repos?per_page=100'); if (!a.ok) return []; return (await a.json()).filter(r => r.private === true && r.permissions?.push).map(r => r.full_name) }
/* Vor jedem Senden: das Repository muss privat sein */
async function guard(key, repo) { const a = await call(key, '/repos/' + repo); if (!a.ok) throw new Err('repo'); if ((await a.json()).private !== true) throw new Err('public') }
async function send(key, repo, text) { await guard(key, repo); const url = `/repos/${repo}/contents/${FILE}`, content = b64(text);
  for (let i = 0; ; i++) { const g = await call(key, url); let sha; if (g.ok) { const d = await g.json(); if (String(d.content || '').replace(/\s/g, '') === content) return; sha = d.sha } else if (g.status !== 404) throw new Err(g.status === 403 ? 'recht' : 'fehler');
    const p = await call(key, url, { method: 'PUT', body: JSON.stringify({ message: 'Zählerstände aktualisiert', content, author: WHO, committer: WHO, ...(sha ? { sha } : {}) }) }); if (p.ok) return; if ((p.status === 409 || p.status === 422) && i < 2) continue; throw new Err(p.status === 403 || p.status === 404 ? 'recht' : 'fehler') } }
const text = { netz: 'Keine Verbindung zu GitHub. Die App versucht es später wieder.', key: 'GitHub nimmt den Zugangsschlüssel nicht an. Er ist falsch oder abgelaufen.', warten: 'GitHub nimmt gerade keine Anfragen an. Die App versucht es später wieder.', repo: 'Dieses Repository ist mit dem Schlüssel nicht erreichbar.', public: 'Dieses Repository ist öffentlich. Die App sendet deine Stände nur an ein privates.', recht: 'Der Schlüssel darf dort nicht schreiben. Er braucht für „Contents“ das Recht „Read and write“.', fehler: 'GitHub hat die Stände nicht angenommen. Die App versucht es später wieder.' };
root.Sync = { expiry: () => { const e = exp; exp = null; return e }, build, repos, send, text, FILE };
if (typeof module !== 'undefined') module.exports = root.Sync;
})(typeof self !== 'undefined' ? self : globalThis);
