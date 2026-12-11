/* Bureau des agents : vue 3D (three.js r128) alimentée par le flux SSE du serveur local.
 *
 * Données (même modèle que Palantir) : chaque session Claude Code = un agent à son bureau dans un
 * service (dev par défaut, marketing / RH selon le nom du projet, modifiable dans le panneau) ; ses
 * sous-agents s'assoient dans le même îlot. Statut -> lieu :
 *   coding / thinking / designing / running -> à son bureau
 *   talking (délégation, messages)         -> salle de réunion
 *   waiting (attend ta réponse)            -> file d'attente dans le bureau du directeur (toi)
 *   idle                                   -> cantine
 *   done                                   -> quitte le bâtiment
 * Les appels d'outils MCP, Skill, WebFetch et WebSearch font venir un visiteur externe jusqu'à l'agent.
 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  if (!window.THREE) {
    $('#load').textContent = "La 3D n'a pas pu se charger (three.js via le réseau, ou WebGL indisponible).";
    return;
  }
  const T = THREE;
  const pad = (n) => String(n).padStart(2, '0');
  const hhmmss = (t) => { const d = t ? new Date(t) : new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const trunc = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const fmt = (n) => Math.round(n).toLocaleString('fr-FR');
  const fmtTok = (n) => (n == null ? '—' : n >= 1e6 ? (n / 1e6).toFixed(2).replace('.', ',') + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' k' : String(n));
  const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

  /* ------------------------------------------------------------ plan du bureau */
  const ROOMS = [
    { k: 'dir', n: 'Direction', x0: -20, x1: -10, z0: -14, z1: -1, f: 'wood' },
    { k: 'rh', n: 'RH', x0: -10, x1: -3, z0: -14, z1: -1, f: 'carpet' },
    { k: 'mkt', n: 'Marketing', x0: -3, x1: 6, z0: -14, z1: -1, f: 'carpet2' },
    { k: 'apollo', n: 'Salle Apollo', x0: 6, x1: 13, z0: -14, z1: -1, f: 'meet' },
    { k: 'wc', n: 'Toilettes', x0: 13, x1: 20, z0: -14, z1: -1, f: 'tile' },
    { k: 'lobby', n: 'Accueil', x0: -20, x1: -12, z0: 1, z1: 14, f: 'lobby', door: -14 },
    { k: 'dev', n: 'Dev', x0: -12, x1: 6, z0: 1, z1: 14, f: 'concrete', door: -3 },
    { k: 'hermes', n: 'Salle Hermès', x0: 6, x1: 12, z0: 1, z1: 14, f: 'meet' },
    { k: 'cant', n: 'Cantine', x0: 12, x1: 20, z0: 1, z1: 14, f: 'cant' },
  ];
  ROOMS.forEach((r) => { r.cx = (r.x0 + r.x1) / 2; r.cz = (r.z0 + r.z1) / 2; r.n0 = r.z1 < 0; r.dx = r.door ?? r.cx; r.spots = []; });
  const RM = Object.fromEntries(ROOMS.map((r) => [r.k, r]));
  const DEPTS = { dev: 'Dev', mkt: 'Marketing', rh: 'RH' };
  const DEPC = { dev: '#60a5fa', mkt: '#fb923c', rh: '#f472b6', dir: '#f5c542' };
  const F = [];
  const CLUSTERS = { dev: [], mkt: [], rh: [] };
  function ws(x, z, yaw, w = 1.6) {
    F.push({ t: 'desk', x, z, yaw, w });
    const s = Math.sin(yaw), c = Math.cos(yaw), sx = x - s * .85, sz = z - c * .85;
    F.push({ t: 'chair', x: sx - s * .12, z: sz - c * .12, yaw });
    return { x: sx, z: sz, yaw };
  }
  function cluster(cx, cz, dept) {
    const seats = [];
    for (const dx of [-.85, .85]) { seats.push(ws(cx + dx, cz - .45, 0)); seats.push(ws(cx + dx, cz + .45, Math.PI)); }
    seats.forEach((s) => { s.room = dept; s.cl = CLUSTERS[dept].length; s.dept = dept; s.by = null; });
    CLUSTERS[dept].push({ seats, owner: null });
  }
  function spot(x, z, yaw, room, t = 'chair') { if (t) F.push({ t, x, z, yaw }); RM[room].spots.push({ x, z, yaw, room, by: null }); }
  // direction (ton bureau) + file d'attente des agents qui attendent ta réponse
  F.push({ t: 'rug', x: -15, z: -7.5, w: 7, d: 6 });
  const BOSS = ws(-15, -9.4, 0, 2.6);
  F.push({ t: 'shelf', x: -15, z: -13.6, yaw: 0, w: 5 }, { t: 'sofa', x: -19.1, z: -9, yaw: Math.PI / 2, w: 2.6 }, { t: 'plant', x: -19.2, z: -13.2, s: 1.2 }, { t: 'plant', x: -10.8, z: -13.2, s: 1 });
  for (let i = 0; i < 8; i++) spot(-17.6 + (i % 4) * 1.75, -6.6 + Math.floor(i / 4) * 1.6, Math.PI, 'dir', null);
  // RH, marketing
  cluster(-6.5, -7.2, 'rh');
  F.push({ t: 'shelf', x: -6.5, z: -13.6, yaw: 0, w: 4 }, { t: 'plant', x: -3.8, z: -13.2, s: 1 }, { t: 'plant', x: -9.3, z: -2, s: .8 });
  cluster(-0.6, -7.2, 'mkt'); cluster(3.6, -7.2, 'mkt');
  F.push({ t: 'tv', x: 1.5, z: -13.85, yaw: 0, w: 4.6, k: 'usage' }, { t: 'plant', x: -2.3, z: -13.2, s: 1.1 }, { t: 'plant', x: 5.3, z: -13.2, s: 1.1 });
  // Apollo
  F.push({ t: 'table', x: 9.5, z: -7.5, w: 1.6, d: 4.4 });
  for (const z of [-9, -7.5, -6]) { spot(8.25, z, Math.PI / 2, 'apollo'); spot(10.75, z, -Math.PI / 2, 'apollo'); }
  spot(9.5, -10.4, 0, 'apollo');
  F.push({ t: 'tv', x: 9.5, z: -13.85, yaw: 0, w: 3.6, k: 'tokens' }, { t: 'plant', x: 12.3, z: -2, s: .9 });
  // WC
  for (let i = 0; i < 3; i++) { const x0 = 13.6 + 2 * i; F.push({ t: 'stall', x0, x1: x0 + 2, z0: -14, z1: -11.2 }); spot(x0 + 1, -12.7, 0, 'wc', null); }
  F.push({ t: 'sink', x: 19.4, z: -5.2 }, { t: 'sink', x: 19.4, z: -3.5 }, { t: 'plant', x: 13.8, z: -2, s: .8 });
  // accueil
  F.push({ t: 'desk', x: -16.8, z: 4.1, yaw: Math.PI, w: 2.4 }, { t: 'rug', x: -15.4, z: 10, w: 4, d: 4.6 }, { t: 'sofa', x: -15.6, z: 13.1, yaw: Math.PI, w: 2.8 }, { t: 'sofa', x: -12.8, z: 9.3, yaw: -Math.PI / 2, w: 2.8 }, { t: 'table', x: -15.2, z: 9.8, w: 1, d: 1.6, h: .4 }, { t: 'plant', x: -19.2, z: 13.2, s: 1.2 }, { t: 'plant', x: -12.8, z: 13.2, s: 1.2 }, { t: 'plant', x: -19.2, z: 2, s: .9 });
  for (const [x, z, y] of [[-16.3, 12.7, Math.PI], [-14.9, 12.7, Math.PI], [-13.5, 8.6, -Math.PI / 2], [-13.5, 10, -Math.PI / 2]]) spot(x, z, y, 'lobby', null);
  // dev
  for (const [cx, cz] of [[-8.5, 4.6], [1.5, 10], [1.5, 4.6], [-8.5, 10], [-3.5, 4.6], [-3.5, 10]]) cluster(cx, cz, 'dev');
  F.push({ t: 'rack', x: 5.2, z: 13.3 }, { t: 'rack', x: 4.3, z: 13.3 }, { t: 'tv', x: -11.85, z: 7.3, yaw: Math.PI / 2, w: 3.4, k: 'sessions' }, { t: 'plant', x: -11.3, z: 13.3, s: 1.1 }, { t: 'plant', x: 5.3, z: 2, s: .9 }, { t: 'plant', x: -11.3, z: 2, s: .9 });
  // Hermès
  F.push({ t: 'round', x: 9, z: 7.5, r: 1.1 });
  for (let k = 0; k < 6; k++) { const th = k * Math.PI / 3; spot(9 + 1.75 * Math.sin(th), 7.5 + 1.75 * Math.cos(th), th + Math.PI, 'hermes'); }
  F.push({ t: 'plant', x: 11.4, z: 13.3, s: 1 }, { t: 'plant', x: 6.6, z: 13.3, s: 1 });
  // cantine
  F.push({ t: 'counter', x0: 12.6, x1: 19.6, z: 13.2 }, { t: 'coffee', x: 18.9, z: 13.2 });
  for (const [tx, tz] of [[14.6, 4.6], [17.9, 4.6], [14.6, 8.6], [17.9, 8.6]]) {
    F.push({ t: 'table', x: tx, z: tz, w: 1.5, d: .9 }, { t: 'lamp', x: tx, z: tz });
    spot(tx - .38, tz - .95, 0, 'cant', 'stool'); spot(tx + .38, tz - .95, 0, 'cant', 'stool'); spot(tx - .38, tz + .95, Math.PI, 'cant', 'stool'); spot(tx + .38, tz + .95, Math.PI, 'cant', 'stool');
  }
  F.push({ t: 'plant', x: 12.7, z: 2, s: .9 });
  // points d'eau, machine à café (compteur du jour), La Poste, tableau des records
  const EXTRA = { water: [], coffee: [] };
  const xspot = (k, x, z, yaw, room) => EXTRA[k].push({ x, z, yaw, room, by: null, stand: true });
  for (const [x, z, room, sx] of [[5.5, 7.3, 'dev', -1], [5.5, -3.4, 'mkt', -1], [-9.5, -4.2, 'rh', 1]]) {
    F.push({ t: 'water', x, z, yaw: sx < 0 ? -Math.PI / 2 : Math.PI / 2 });
    const py = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    xspot('water', x + sx * .8, z - .45, py + sx * .35, room); xspot('water', x + sx * .8, z + .45, py - sx * .35, room);
  }
  F.push({ t: 'espresso', x: 18.6, z: 1.5, yaw: 0 });
  xspot('coffee', 18.2, 2.6, Math.PI, 'cant'); xspot('coffee', 19.2, 2.7, Math.PI + .3, 'cant'); xspot('coffee', 17.3, 2.8, Math.PI - .5, 'cant');
  const POST = { x: -18.8, z: 9.4, yaw: Math.PI / 2 };
  F.push({ t: 'post', x: -18.0, z: 9.4, yaw: Math.PI / 2 }, { t: 'board', x: -13.4, z: 5.6, yaw: 0 });
  const CLEAN_PTS = [[-6, -2.4], [0, -2.6], [9.5, -3], [16.5, -7], [-15, -3], [-16.5, 6.5], [-6, 7.3], [-1, 7.3], [4.5, 12.4], [9, 11.6], [16, 11], [16.2, 6.6], [-2, 2.4], [9.5, -12], [16.5, -9.6], [-6.5, -11], [1.5, -11], [-17, -12]];

  /* ------------------------------------------------------------ état */
  const state = { agents: new Map(), usage: { real: null, demo: null }, demo: false };
  const ents = new Map(); // id -> entité animée
  const visitors = [];
  const feed = [];
  const extLog = [];
  let sel = null, hov = null, hovN = null;
  const STATUS = {
    thinking: ['Réfléchit', '#a78bfa'], coding: ['Code', '#34d399'], designing: ['Design', '#f472b6'], running: ['Exécute', '#60a5fa'],
    talking: ['Délègue', '#22d3ee'], waiting: ['Attend ta réponse', '#fbbf24'], idle: ['En pause', '#fb923c'], done: ['Terminé', '#94a3b8'],
  };
  const st = (a) => STATUS[a.status] || ['…', '#94a3b8'];
  const isSession = (a) => a.kind === 'session';
  const label = (a) => (isSession(a) ? a.project : a.subagentType || 'sous-agent');
  const testsKo = (a) => { const s = isSession(a) ? a : state.agents.get(a.sessionId); return !!(s && s.tests && s.tests.rainUntil && s.tests.rainUntil > Date.now()); };
  function log(text) { feed.unshift({ t: Date.now(), text }); if (feed.length > 60) feed.pop(); }
  const localDay = (t) => { const d = t ? new Date(t) : new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dur = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + pad(m % 60); };
  const budget = () => { const b = parseFloat(store.get('office.budget')); return b > 0 ? b : 20; };
  // records du jour (gardés dans le navigateur pour survivre aux sessions terminées ; la démo ne compte pas)
  const recMem = {};
  function records() {
    const k = 'office.rec.' + localDay();
    let R = null; try { R = JSON.parse(store.get(k) || 'null'); } catch {}
    R = R || {};
    const keep = (slot, n, v) => { if (v > 0 && (!R[slot] || v > R[slot].v)) R[slot] = { n, v }; };
    for (const a of state.agents.values()) {
      if (!isSession(a) || a.demo || window.OFFICE_REPLAY) continue;
      const c = a.counters || {};
      keep('emp', a.project, (a.tokens && a.tokens.total) || 0);
      keep('ref', a.project, (c.Edit || 0) + (c.MultiEdit || 0) + (c.Write || 0));
      if (a.startedAt && a.status !== 'done') keep('long', a.project, Date.now() - a.startedAt);
    }
    store.set(k, JSON.stringify(R));
    // en démo (ou dans l'aperçu), on montre les records de la démo sans les enregistrer
    const demoAgents = [...state.agents.values()].filter((a) => isSession(a) && (a.demo || window.OFFICE_REPLAY));
    if (!demoAgents.length) return R;
    const D = {};
    for (const a of demoAgents) {
      const c = a.counters || {}, put = (slot, v) => { if (v > 0 && (!recMem[slot] || v >= recMem[slot].v || recMem[slot].n === a.project)) recMem[slot] = { n: a.project, v }; };
      put('emp', (a.tokens && a.tokens.total) || 0); put('ref', (c.Edit || 0) + (c.MultiEdit || 0) + (c.Write || 0)); if (a.startedAt) put('long', Date.now() - a.startedAt);
    }
    for (const s of ['emp', 'ref', 'long']) D[s] = R[s] && (!recMem[s] || R[s].v >= recMem[s].v) ? R[s] : recMem[s];
    return D;
  }

  const RULES = [
    [/market|seo|brand|social|newsletter|campagn|content|ads\b|blog|landing|portfolio|site|copy/i, 'mkt'],
    [/(^|[^a-z])(rh|hr)([^a-z]|$)|recrut|hiring|paie|payroll|onboard|people|talent/i, 'rh'],
  ];
  function deptOf(a) {
    const s = isSession(a) ? a : state.agents.get(a.sessionId) || a;
    const o = store.get('office.dept.' + s.project);
    if (o && DEPTS[o]) return o;
    for (const [re, d] of RULES) if (re.test(s.project || '')) return d;
    return 'dev';
  }

  /* ------------------------------------------------------------ places */
  function allSeats() { const out = []; for (const d in CLUSTERS) for (const c of CLUSTERS[d]) out.push(...c.seats); return out; }
  function release(e) {
    if (e.seat) { e.seat.by = null; const c = CLUSTERS[e.seat.dept][e.seat.cl]; if (c.owner === e.id) c.owner = null; e.seat = null; }
    if (e.spot) { e.spot.by = null; e.spot = null; }
  }
  function seatFor(e) {
    const a = e.a, dept = deptOf(a);
    const take = (s) => { s.by = e.id; return s; };
    if (isSession(a)) {
      const order = [dept, ...Object.keys(CLUSTERS).filter((d) => d !== dept)];
      for (const d of order) for (const c of CLUSTERS[d]) if (c.owner === a.id || (!c.owner && c.seats.every((s) => !s.by))) { c.owner = a.id; const s = c.seats.find((s) => !s.by); if (s) return take(s); }
    } else {
      const pe = ents.get(a.sessionId);
      if (pe && pe.seat) { const c = CLUSTERS[pe.seat.dept][pe.seat.cl]; const s = c.seats.find((s) => !s.by); if (s) return take(s); }
      const s = CLUSTERS[dept].flatMap((c) => c.seats).find((s) => !s.by && !CLUSTERS[dept][s.cl].owner);
      if (s) return take(s);
    }
    const any = allSeats().find((s) => !s.by);
    return any ? take(any) : null;
  }
  function freeSpot(room, e) { const f = (EXTRA[room] || RM[room].spots).filter((s) => !s.by); if (!f.length) return null; const s = f[hash(e.id) % f.length]; s.by = e.id; return s; }
  function route(from, to, p) {
    const pts = [];
    if (from !== to) {
      const f = RM[from], t = RM[to];
      if (f) pts.push({ x: f.dx, z: f.n0 ? -2.2 : 2.2 }, { x: f.dx, z: 0 });
      if (t) pts.push({ x: t.dx, z: 0 }, { x: t.dx, z: t.n0 ? -2.2 : 2.2 });
      else pts.push({ x: p.x, z: 0 });
    }
    pts.push(p);
    return pts;
  }
  /* ------------------------------------------------------------ navigation : grille + A* (contourne murs et meubles) */
  const NAV = { x0: -30, z0: -15, cs: .2, nx: 0, nz: 0, g: null };
  const WALLS = [];
  function buildNav() {
    const N = NAV, R = .24; N.nx = Math.ceil(51 / N.cs); N.nz = Math.ceil(30 / N.cs);
    const g = N.g = new Uint8Array(N.nx * N.nz);
    const cx = (i) => N.x0 + (i + .5) * N.cs, cz = (j) => N.z0 + (j + .5) * N.cs;
    // dehors : seul le couloir d'entrée est praticable
    for (let j = 0; j < N.nz; j++) for (let i = 0; i < N.nx; i++) {
      const x = cx(i), z = cz(j);
      if (x > 19.8 || z < -13.8 || z > 13.8 || (x < -19.8 && Math.abs(z) > .9)) g[j * N.nx + i] = 1;
    }
    // rectangle orienté (centre, demi-tailles locales, cap) gonflé du rayon d'un perso
    const rect = (x, z, hw, hd, yaw = 0, r = R) => {
      const c = Math.cos(yaw), s = Math.sin(yaw), ext = Math.hypot(hw, hd) + r;
      const i0 = Math.max(0, Math.floor((x - ext - N.x0) / N.cs)), i1 = Math.min(N.nx - 1, Math.ceil((x + ext - N.x0) / N.cs));
      const j0 = Math.max(0, Math.floor((z - ext - N.z0) / N.cs)), j1 = Math.min(N.nz - 1, Math.ceil((z + ext - N.z0) / N.cs));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = cx(i) - x, dz = cz(j) - z, lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) <= hw + r && Math.abs(lz) <= hd + r) g[j * N.nx + i] = 1;
      }
    };
    const local = (it, lx, lz) => { const c = Math.cos(it.yaw || 0), s = Math.sin(it.yaw || 0); return [it.x + lx * c + lz * s, it.z - lx * s + lz * c]; };
    for (const w of WALLS) rect((w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2, Math.abs(w.x1 - w.x0) / 2 + .07, Math.abs(w.z1 - w.z0) / 2 + .07, 0, .18);
    for (const it of F) {
      switch (it.t) {
        case 'desk': rect(it.x, it.z, it.w / 2, .4, it.yaw); break;
        case 'table': rect(it.x, it.z, it.w / 2, it.d / 2); break;
        case 'round': rect(it.x, it.z, it.r * .85, it.r * .85); break;
        case 'sofa': rect(it.x, it.z, it.w / 2, .42, it.yaw); break;
        case 'plant': rect(it.x, it.z, .3 * (it.s || 1), .3 * (it.s || 1)); break;
        case 'shelf': rect(it.x, it.z, it.w / 2, .18, it.yaw); break;
        case 'stall': rect(it.x0, (it.z0 + it.z1) / 2, .03, (it.z1 - it.z0) / 2, 0, .15); if (it.x1 > 19.5) rect(it.x1, (it.z0 + it.z1) / 2, .03, (it.z1 - it.z0) / 2, 0, .15); break;
        case 'sink': rect(it.x, it.z, .25, .28); break;
        case 'counter': rect((it.x0 + it.x1) / 2, it.z, (it.x1 - it.x0) / 2, .35); break;
        case 'rack': rect(it.x, it.z, .4, .4); break;
        case 'water': rect(it.x, it.z, .2, .2); break;
        case 'espresso': rect(it.x, it.z, .85, .31, it.yaw); break;
        case 'post': { rect(it.x, it.z, 1.6, .3, it.yaw); const [a, b] = local(it, 0, -1.5); rect(a, b, 1.7, .18, it.yaw); const [c, d] = local(it, -2.1, .1); rect(c, d, .25, .25); break; }
        case 'board': rect(it.x, it.z, 1.0, .06, it.yaw, .2); break;
      }
    }
  }
  const navFree = (x, z) => { const N = NAV, i = Math.floor((x - N.x0) / N.cs), j = Math.floor((z - N.z0) / N.cs); return i >= 0 && j >= 0 && i < N.nx && j < N.nz && !N.g[j * N.nx + i]; };
  function nearestFree(i, j) {
    const N = NAV; if (i >= 0 && j >= 0 && i < N.nx && j < N.nz && !N.g[j * N.nx + i]) return [i, j];
    for (let r = 1; r < 14; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < N.nx && b < N.nz && !N.g[b * N.nx + a]) return [a, b];
    }
    return null;
  }
  function sight(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / .08); for (let k = 1; k < n; k++) if (!navFree(ax + (bx - ax) * k / n, az + (bz - az) * k / n)) return false; return true; }
  function astar(si, sj, ti, tj) {
    const N = NAV, W = N.nx, n = W * N.nz, gs = new Float32Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), closed = new Uint8Array(n);
    const heap = [], push = (k, f) => { heap.push([f, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top[1]; };
    const h = (i, j) => { const dx = Math.abs(i - ti), dz = Math.abs(j - tj); return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz); };
    const s = sj * W + si, t = tj * W + ti; gs[s] = 0; push(s, h(si, sj));
    while (heap.length) {
      const k = pop(); if (k === t) break; if (closed[k]) continue; closed[k] = 1;
      const i = k % W, j = (k / W) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue; const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= W || b >= N.nz) continue;
        const q = b * W + a; if (N.g[q] || closed[q]) continue;
        if (di && dj && (N.g[j * W + a] || N.g[b * W + i])) continue; // pas de coupe en diagonale contre un coin
        const ng = gs[k] + (di && dj ? Math.SQRT2 : 1); if (ng < gs[q]) { gs[q] = ng; from[q] = k; push(q, ng + h(a, b)); }
      }
    }
    if (from[t] < 0 && s !== t) return null;
    const out = []; for (let k = t; k >= 0 && k !== s; k = from[k]) out.push(k); out.push(s); return out.reverse();
  }
  function nav(sx, sz, p) {
    const N = NAV; if (!N.g) return [p];
    const s = nearestFree(Math.floor((sx - N.x0) / N.cs), Math.floor((sz - N.z0) / N.cs)), t = nearestFree(Math.floor((p.x - N.x0) / N.cs), Math.floor((p.z - N.z0) / N.cs));
    if (!s || !t) return [p];
    const cells = astar(s[0], s[1], t[0], t[1]); if (!cells) return [p];
    const pts = cells.map((k) => ({ x: N.x0 + (k % N.nx + .5) * N.cs, z: N.z0 + (((k / N.nx) | 0) + .5) * N.cs }));
    // lissage : on garde seulement les points nécessaires (ligne de vue libre)
    const out = []; let cur = { x: sx, z: sz }, k = 0;
    if (!navFree(sx, sz)) { out.push(pts[0]); cur = pts[0]; }
    while (k < pts.length - 1) { let m = pts.length - 1; while (m > k + 1 && !sight(cur.x, cur.z, pts[m].x, pts[m].z)) m--; out.push(pts[m]); cur = pts[m]; k = m; }
    if (out.length && Math.hypot(out[out.length - 1].x - p.x, out[out.length - 1].z - p.z) < .15) out.pop();
    out.push(p); return out;
  }
  const roomAt = (x, z) => ROOMS.find((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);

  function desired(e) {
    const a = e.a;
    const now = Date.now();
    if (e.meetUntil > now && a.status !== 'waiting' && !(isSession(a) && a.status === 'done')) return e.meetRoom || 'apollo';
    if (e.partyUntil > now && a.status !== 'waiting' && a.status !== 'done') return 'cant';
    if (e.briefUntil > now && ents.get(e.briefOf)?.seat) return 'brief';
    if (a.status === 'done') return 'leave';
    if (a.status === 'waiting') return 'dir';
    if (a.status === 'idle' && isSession(a) && now - (e.idleAt || 0) > 15000) {
      // pause : on change d'endroit toutes les 2 minutes (cantine, café, fontaine, toilettes)
      const k = hash(a.id + Math.floor((e.idleAt || 0) / 1000) + ':' + Math.floor((now - (e.idleAt || 0)) / 120000)) % 7;
      return ['wc', 'water', 'coffee', 'cant', 'cant', 'water', 'cant'][k];
    }
    return 'seat';
  }
  function retarget(e, quiet) {
    const k = desired(e);
    if (k === e.tk && (k !== 'seat' || e.seat)) return;
    e.tk = k;
    if (e.spot) { e.spot.by = null; e.spot = null; }
    const cur = roomAt(e.x, e.z);
    const from = cur ? cur.k : null;
    let p, room;
    if (k === 'leave') { e.leaving = true; e.path = nav(e.x, e.z, { x: -29, z: 0 }); return; }
    if (k === 'brief') {
      const b = ents.get(e.briefOf).seat, c = Math.cos(b.yaw), sn = Math.sin(b.yaw);
      p = { x: b.x + c * .9, z: b.z - sn * .9, yaw: b.yaw - Math.PI / 2 }; room = b.room;
    } else if (k === 'seat') { if (!e.seat) e.seat = seatFor(e); p = e.seat; room = e.seat ? e.seat.room : 'cant'; }
    else { e.spot = freeSpot(k, e); p = e.spot; room = p ? p.room : k; }
    if (!p) { p = e.seat || { x: RM.cant.cx, z: RM.cant.cz }; room = roomAt(p.x, p.z)?.k; }
    if (quiet) { e.x = p.x; e.z = p.z; e.yaw = p.yaw || 0; e.path = []; return; }
    e.path = nav(e.x, e.z, p);
  }
  function ensureEnt(a, quiet) {
    let e = ents.get(a.id);
    if (e) { e.a = a; return e; }
    if (a.status === 'done' && quiet) return null;
    e = { id: a.id, a, x: -28, z: 0, yaw: Math.PI / 2, path: [], tk: null, seat: null, spot: null, idleAt: quiet ? 0 : Date.now() };
    if (!isSession(a)) { const pe = ents.get(a.sessionId); if (pe) { e.x = pe.x + .4; e.z = pe.z + .4; } }
    ents.set(a.id, e);
    if (scene) mkEntMesh(e);
    retarget(e, quiet);
    return e;
  }
  function dropEnt(e) {
    release(e);
    if (e.m) root.remove(e.m.g);
    if (e.lb) { e.lb.el.remove(); e.lb.dead = true; }
    ents.delete(e.id);
    if (sel === e.id) sel = null;
  }

  /* ------------------------------------------------------------ données entrantes */
  function applySnapshot(snap) {
    for (const e of [...ents.values()]) dropEnt(e);
    state.agents.clear();
    for (const a of snap.agents || []) state.agents.set(a.id, a);
    state.usage = snap.usage || { real: null, demo: null };
    setDemo(!!snap.demo);
    const list = [...state.agents.values()];
    for (const a of list.filter(isSession)) ensureEnt(a, true);
    for (const a of list.filter((a) => !isSession(a))) ensureEnt(a, true);
    for (const e of ents.values()) trackFiles(e);
    feed.length = 0;
    list.filter((a) => a.lastAction).sort((x, y) => (x.lastActionAt || 0) - (y.lastActionAt || 0)).slice(-20).forEach((a) => feed.unshift({ t: a.lastActionAt || Date.now(), text: label(a) + ' · ' + a.lastAction }));
    hud(true);
  }
  function onAgent(a) {
    const prev = state.agents.get(a.id);
    state.agents.set(a.id, a);
    if (!prev) log(isSession(a) ? a.project + ' arrive au bureau' : (state.agents.get(a.sessionId)?.project || '') + ' appelle ' + label(a) + ' en renfort');
    else {
      if (a.lastAction && a.lastAction !== prev.lastAction) log(label(a) + ' · ' + a.lastAction);
      if (a.status === 'waiting' && prev.status !== 'waiting') log(label(a) + ' frappe à ta porte : ' + trunc(a.waiting?.message || 'attend ta réponse', 90));
      if (a.status === 'done' && prev.status !== 'done') log(label(a) + (isSession(a) ? ' quitte le bureau' : ' a fini sa mission'));
    }
    // un sous-agent passe d'abord au bureau de sa session (briefing), et y repasse pour rendre son travail
    if (!isSession(a) && (!prev || (a.status === 'done' && prev.status !== 'done'))) {
      const ce = prev ? ents.get(a.id) : ensureEnt(a, false);
      if (ce && ents.get(a.sessionId)) { ce.briefUntil = Date.now() + 60000; ce.briefArrived = false; ce.briefOf = a.sessionId; ce.tk = null; }
    }
    const e = ensureEnt(a, false);
    if (e && a.status === 'idle' && (!prev || prev.status !== 'idle')) e.idleAt = Date.now();
    if (e) { trackFiles(e); retarget(e, false); }
    if (prev) lifeOnAgent(a, prev, e);
  }
  function onRemove(d) {
    const a = state.agents.get(d.id);
    state.agents.delete(d.id);
    const e = ents.get(d.id);
    if (e && !e.leaving) { e.a = { ...(a || e.a), status: 'done' }; retarget(e, false); }
  }
  function visitorName(en) {
    const tool = en.tool || '';
    if (tool.startsWith('mcp__')) return 'MCP · ' + (tool.split('__')[1] || '?');
    if (tool === 'Skill') { const s = en.params && en.params.skill; return 'Skill · ' + (typeof s === 'string' ? trunc(s, 18) : 'skill'); }
    if (tool === 'WebFetch') { const h = en.params && en.params.host; return 'Web · ' + (typeof h === 'string' ? trunc(h, 18) : 'page'); }
    if (tool === 'WebSearch') return 'Recherche web';
    return null;
  }
  function onLog(en) {
    if (!en) return;
    lifeOnLog(en);
    const name = visitorName(en);
    if (name && /mail|slack|outlook|teams|discord|message|telegram|whatsapp/i.test(name)) { const h = ents.get(en.agentId) || ents.get(en.sessionId); if (h) { postTo(h, name); extLog.unshift({ t: en.t || Date.now(), name, who: label(h.a) }); return; } }
    if (!name) return;
    const host = ents.get(en.agentId) || ents.get(en.sessionId);
    extLog.unshift({ t: en.t || Date.now(), name, who: host ? label(host.a) : en.project || '' });
    if (extLog.length > 30) extLog.pop();
    if (!host) return;
    const same = visitors.find((v) => v.name === name && v.host === host && v.state !== 'out');
    if (same) { same.timer = Math.max(same.timer, 6); return; }
    if (visitors.filter((v) => v.state !== 'out').length >= 8) return;
    const v = { id: 'v' + Math.random().toString(36).slice(2), name, host, x: -28, z: (Math.random() - .5) * .8, yaw: Math.PI / 2, state: 'in', timer: 6 };
    const p = { x: host.x + Math.cos(host.yaw) * .95, z: host.z - Math.sin(host.yaw) * .95 };
    const r = roomAt(host.x, host.z);
    v.path = nav(v.x, v.z, p);
    visitors.push(v);
    if (scene) mkVisitorMesh(v);
  }
  function setDemo(on) { state.demo = on; $('#demo').setAttribute('aria-pressed', on); $('#demo').textContent = on ? 'Démo active' : 'Mode démo'; }
  $('#demo').addEventListener('click', () => {
    if (window.OFFICE_REPLAY) return;
    fetch(state.demo ? 'demo/stop' : 'demo/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json()).then((d) => setDemo(!!d.demo)).catch(() => {});
  });
  function setConn(ok, text) { $('#conn').className = 'dot ' + (ok ? 'ok' : 'ko'); $('#connt').textContent = text || (ok ? 'En direct' : 'Hors ligne'); }
  function onFx(fx) {
    if (!fx || fx.type !== 'eagle') return;
    const A = ents.get(fx.from), B = fx.to ? ents.get(fx.to) : null;
    if (!A || !B) return;
    const room = hash(fx.from) % 2 ? 'apollo' : 'hermes', until = Date.now() + 12000;
    for (const e of [A, B]) { e.meetUntil = until; e.meetRoom = room; e.tk = null; retarget(e, false); }
    log(label(A.a) + ' et ' + label(B.a) + ' se retrouvent en ' + RM[room].n);
  }
  const handlers = { fx: onFx, snapshot: applySnapshot, agent: onAgent, remove: onRemove, log: onLog, usage: (u) => { state.usage = u || { real: null, demo: null }; }, demo: (d) => setDemo(!!d.on) };
  // pendant le rejeu de la journée, le direct continue d'arriver dans une copie à part
  const tl = { on: false, play: false, i: 0, acc: 0, speed: 4, frames: [], saved: null };
  const shadow = {
    snapshot: (s) => { tl.saved = { agents: s.agents || [], usage: s.usage, demo: !!s.demo }; },
    agent: (a) => { const L = tl.saved.agents, k = L.findIndex((x) => x.id === a.id); if (k < 0) L.push(a); else L[k] = a; },
    remove: (d) => { tl.saved.agents = tl.saved.agents.filter((x) => x.id !== d.id); },
    usage: (u) => { tl.saved.usage = u; }, demo: (d) => { tl.saved.demo = !!d.on; },
  };
  function dispatch(name, data) { if (tl.on) { if (shadow[name]) shadow[name](data); return; } handlers[name](data); }
  function connect() {
    if (window.OFFICE_REPLAY) return replay(window.OFFICE_REPLAY);
    const es = new EventSource('stream');
    for (const name in handlers) es.addEventListener(name, (m) => { try { dispatch(name, JSON.parse(m.data)); } catch (err) { console.error('[office]', name, err); } });
    es.onopen = () => setConn(true);
    es.onerror = () => setConn(false);
  }
  function replay(rec) {
    setConn(true, 'Rejeu de démo');
    $('#sub').textContent = 'Rejeu enregistré du mode démo';
    let i = 0, t0 = performance.now();
    const step = () => {
      const now = performance.now() - t0;
      while (i < rec.length && rec[i].dt <= now) { const r = rec[i++]; try { handlers[r.type] && dispatch(r.type, r.data); } catch (err) { console.error(err); } }
      if (i >= rec.length) { i = 0; t0 = performance.now(); }
      setTimeout(step, 100);
    };
    step();
  }

  /* ------------------------------------------------------------ scène */
  const C = { base: 0x141a24, corr: 0x30343b, wood: 0x7a5236, carpet: 0x2e3c52, carpet2: 0x51344a, meet: 0x6a4c34, tile: 0xd5dbe0, lobby: 0x4a3f36, concrete: 0x454b54, cant: 0x9a7550, wall: 0xe7e2d8, desk: 0xf1eee8, leg: 0x2a2f36, mon: 0x101318, scr: 0x58c4ff, chair: 0x20262f, plant: 0x3e8e52, pot: 0xd8d2c4, sofa: 0x7f9c93, table: 0x8a6040, rug: 0xa8452f, shelf: 0x5a3c28, metal: 0x9aa4ae, glass: 0xbfe8ff, counter: 0xe9e4da, stall: 0xa9b7c2 };
  const WALL_H = 2.3, EXT_H = 3.4, LOW = .35;
  const MC = {};
  const canvas = $('#c');
  const ren = new T.WebGLRenderer({ canvas, antialias: true });
  ren.setPixelRatio(Math.min(devicePixelRatio, 2));
  ren.shadowMap.enabled = true; ren.shadowMap.type = T.PCFSoftShadowMap;
  ren.toneMapping = T.ACESFilmicToneMapping; ren.toneMappingExposure = 1.35;
  const scene = new T.Scene();
  scene.background = new T.Color(0x0b111c);
  scene.fog = new T.Fog(0x0b111c, 70, 140);
  const root = new T.Group(); scene.add(root);
  const mat = (c, o) => { const k = c + '|' + (o ? JSON.stringify(o) : ''); return MC[k] || (MC[k] = new T.MeshStandardMaterial(Object.assign({ color: c, roughness: .62, metalness: .04 }, o))); };
  function add(geo, c, x, y, z, p, o) { const m = new T.Mesh(geo, c && c.isMaterial ? c : mat(c, o)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; (p || root).add(m); return m; }
  const box = (w, h, d, c, x, y, z, p, o) => add(new T.BoxGeometry(w, h, d), c, x, y + h / 2, z, p, o);
  const cyl = (a, b, h, c, x, y, z, p, s = 16, o) => add(new T.CylinderGeometry(a, b, h, s), c, x, y + h / 2, z, p, o);
  const ball = (r, c, x, y, z, p, o) => add(new T.IcosahedronGeometry(r, 1), c, x, y, z, p, o);
  function grp(x, z, yaw, p) { const g = new T.Group(); g.position.set(x, 0, z); g.rotation.y = yaw || 0; (p || root).add(g); return g; }

  const tvs = [];
  function tvTex(k) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const tx = new T.CanvasTexture(cv); const o = { cv, tx, k }; tvs.push(o); drawTV(o); return tx; }
  function usage() { return state.usage.real || state.usage.demo || null; }
  function drawTV(o) {
    const g = o.cv.getContext('2d'), ac = '#ffb86b', u = usage();
    g.fillStyle = '#0a0f16'; g.fillRect(0, 0, 512, 256); g.fillStyle = ac; g.font = '700 30px sans-serif';
    if (o.k === 'usage') {
      g.fillText('Limites d\'usage', 24, 48);
      const f = u && u.five ? Math.round(u.five.pct) : null, s = u && u.seven ? Math.round(u.seven.pct) : null;
      g.font = '800 92px sans-serif'; g.fillText(f == null ? '—' : f + '%', 24, 160); g.fillStyle = '#fff'; g.fillText(s == null ? '—' : s + '%', 280, 160);
      g.font = '600 24px sans-serif'; g.fillStyle = '#aab'; g.fillText('5 heures', 30, 205); g.fillText('7 jours', 286, 205);
    } else if (o.k === 'tokens') {
      g.fillText('Aujourd\'hui', 24, 48);
      const tok = u && u.today && u.today.tokens ? u.today.tokens.total : null, cost = u && u.today ? u.today.costUsd : null;
      g.font = '800 80px sans-serif'; g.fillText(fmtTok(tok), 24, 150); g.font = '700 40px sans-serif'; g.fillStyle = '#fff'; g.fillText(cost == null ? '' : cost.toFixed(2) + ' $', 24, 212);
    } else if (o.k === 'coffee') {
      const tok = u && u.today && u.today.tokens ? u.today.tokens.total : null, cost = u && u.today ? u.today.costUsd : null, bud = budget();
      const p = cost == null ? 0 : Math.min(1, cost / bud);
      g.fillStyle = '#1a1006'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#ffcf8a'; g.font = '800 28px sans-serif'; g.fillText('CAFÉ DU JOUR', 24, 44);
      g.font = '600 22px sans-serif'; g.fillStyle = '#c9a27a'; g.fillText(fmtTok(tok) + ' jetons', 300, 44);
      g.font = '800 86px sans-serif'; g.fillStyle = '#fff'; g.fillText(cost == null ? '—' : cost.toFixed(2) + ' $', 24, 140);
      g.fillStyle = '#3a2614'; g.fillRect(24, 170, 464, 26); g.fillStyle = p >= .9 ? '#f87171' : p >= .6 ? '#fbbf24' : '#34d399'; g.fillRect(24, 170, 464 * p, 26);
      g.font = '600 22px sans-serif'; g.fillStyle = '#c9a27a'; g.fillText(Math.round(p * 100) + ' % du budget (' + bud + ' $/jour)', 24, 232);
    } else if (o.k === 'records') {
      const R = records();
      g.fillStyle = '#0d1a14'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#f5c542'; g.font = '800 30px sans-serif'; g.fillText('RECORDS DU JOUR', 24, 44);
      const rows = [['Employé du mois', R.emp ? R.emp.n : '—', R.emp ? fmtTok(R.emp.v) + ' jetons' : ''], ['Plus gros refacto', R.ref ? R.ref.n : '—', R.ref ? R.ref.v + ' éditions' : ''], ['Plus longue session', R.long ? R.long.n : '—', R.long ? dur(R.long.v) : '']];
      rows.forEach(([l, n, v], i) => { const y = 96 + i * 58; g.font = '600 19px sans-serif'; g.fillStyle = '#8fb5a3'; g.fillText(l, 24, y - 20); g.font = '800 27px sans-serif'; g.fillStyle = '#fff'; g.fillText(trunc(n, 18), 24, y + 8); g.fillStyle = '#f5c542'; g.font = '700 22px sans-serif'; g.fillText(v, 330, y + 8); });
    } else {
      g.fillText('Sessions', 24, 48); g.font = '600 22px monospace';
      const ss = [...state.agents.values()].filter((a) => isSession(a) && a.status !== 'done').slice(0, 5);
      if (!ss.length) { g.fillStyle = '#cfe'; g.fillText('Personne au bureau', 24, 100); }
      ss.forEach((a, i) => { g.fillStyle = st(a)[1]; g.fillText('● ', 24, 96 + i * 34); g.fillStyle = '#cfe'; g.fillText(trunc(a.project, 18) + '  ' + st(a)[0], 52, 96 + i * 34); });
    }
    o.tx.needsUpdate = true;
  }
  const blink = [];
  function drawItem(it) {
    switch (it.t) {
      case 'desk': { const g = grp(it.x, it.z, it.yaw); box(it.w, .07, .8, C.desk, 0, .7, 0, g); box(.06, .7, .7, C.leg, -(it.w / 2 - .08), 0, 0, g); box(.06, .7, .7, C.leg, it.w / 2 - .08, 0, 0, g);
        box(.72, .44, .04, C.mon, 0, .92, .2, g); box(.06, .18, .06, C.leg, 0, .77, .22, g); const sc = new T.Mesh(new T.PlaneGeometry(.64, .36), new T.MeshBasicMaterial({ color: C.scr })); sc.position.set(0, 1.14, .175); sc.rotation.y = Math.PI; g.add(sc);
        box(.42, .02, .14, C.leg, 0, .77, -.14, g); if (it.w > 2) { box(.72, .44, .04, C.mon, .8, .92, .1, g); const s2 = sc.clone(); s2.position.x = .8; s2.position.z = .075; g.add(s2); } break; }
      case 'chair': { const g = grp(it.x, it.z, it.yaw); box(.46, .08, .46, C.chair, 0, .4, 0, g); box(.46, .5, .06, C.chair, 0, .48, -.24, g); cyl(.03, .03, .4, C.leg, 0, 0, 0, g, 8); break; }
      case 'stool': cyl(.2, .2, .06, C.chair, it.x, .5, it.z); cyl(.04, .04, .5, C.leg, it.x, 0, it.z, null, 8); break;
      case 'table': { const h = it.h || .72; box(it.w, .07, it.d, C.table, it.x, h, it.z); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(.06, h, .06, C.leg, it.x + sx * (it.w / 2 - .08), 0, it.z + sz * (it.d / 2 - .08)); break; }
      case 'round': cyl(it.r, it.r, .07, C.table, it.x, .72, it.z, null, 40); cyl(.08, .1, .72, C.leg, it.x, 0, it.z, null, 12); break;
      case 'sofa': { const g = grp(it.x, it.z, it.yaw); box(it.w, .42, .85, C.sofa, 0, 0, 0, g); box(it.w, .5, .22, C.sofa, 0, .42, -.32, g); box(.22, .6, .85, C.sofa, -it.w / 2 + .11, 0, 0, g); box(.22, .6, .85, C.sofa, it.w / 2 - .11, 0, 0, g); break; }
      case 'plant': { const k = it.s || 1; cyl(.22 * k, .16 * k, .42 * k, C.pot, it.x, 0, it.z, null, 12); ball(.42 * k, C.plant, it.x, .8 * k, it.z); ball(.3 * k, C.plant, it.x + .15 * k, 1.15 * k, it.z - .1 * k); ball(.24 * k, C.plant, it.x - .18 * k, 1.05 * k, it.z + .12 * k); break; }
      case 'shelf': { const g = grp(it.x, it.z, it.yaw); box(it.w, 2, .36, C.shelf, 0, 0, 0, g); const pal = [0xb5543a, 0x3d5a80, 0xe0c070, 0x4b7f52, 0xd8d2c4]; let n = 0; for (const y of [.3, .95, 1.55]) for (let x = -it.w / 2 + .15; x < it.w / 2 - .15; x += .14) if ((n++ * 7) % 5) box(.11, .35 + ((n * 13) % 15) / 100, .26, pal[n % 5], x, y, .06, g); break; }
      case 'stall': box(.06, 1.7, it.z1 - it.z0, C.stall, it.x0, 0, (it.z0 + it.z1) / 2); if (it.x1 > 19.5) box(.06, 1.7, it.z1 - it.z0, C.stall, it.x1, 0, (it.z0 + it.z1) / 2); cyl(.22, .18, .45, 0xffffff, (it.x0 + it.x1) / 2, 0, it.z0 + .55); break;
      case 'sink': box(.5, .85, .55, C.counter, it.x, 0, it.z); box(.05, .7, .5, 0x9fc8e0, 19.85, 1.2, it.z); break;
      case 'counter': box(it.x1 - it.x0, .95, .7, C.counter, (it.x0 + it.x1) / 2, 0, it.z); box(it.x1 - it.x0, .05, .72, C.wood, (it.x0 + it.x1) / 2, .95, it.z); break;
      case 'coffee': box(.45, .55, .4, 0x1c1c1c, it.x, 1, it.z); ball(.05, 0xff4d4d, it.x + .12, 1.4, it.z - .21, null, { emissive: 0xff2222 }); break;
      case 'rug': box(it.w, .02, it.d, C.rug, it.x, 0, it.z); break;
      case 'rack': { box(.8, 2.1, .8, 0x14181f, it.x, 0, it.z); for (let i = 0; i < 6; i++) { const m = box(.5, .04, .02, 0, it.x, .3 + i * .3, it.z - .41); m.material = new T.MeshBasicMaterial({ color: i % 2 ? 0x34d399 : 0x60a5fa }); blink.push(m); } break; }
      case 'lamp': cyl(.01, .01, 1.4, 0x111111, it.x, 1.9, it.z, null, 4); cyl(.25, .05, .2, 0x222222, it.x, 1.75, it.z); ball(.09, 0xffe2b0, it.x, 1.72, it.z, null, { emissive: 0xffd28a, emissiveIntensity: 1.4 }); break;
      case 'water': { const g = grp(it.x, it.z, it.yaw); box(.4, .95, .4, 0xe9edf1, 0, 0, 0, g); box(.3, .06, .08, 0x9aa4ae, 0, .62, .21, g);
        cyl(.16, .16, .42, 0, 0, .95, 0, g, 16).material = new T.MeshStandardMaterial({ color: 0x5ab4ff, transparent: true, opacity: .55, roughness: .1 });
        ball(.025, 0x60a5fa, -.06, .75, .21, g, { emissive: 0x3b82f6 }); ball(.025, 0xf87171, .06, .75, .21, g, { emissive: 0xdc2626 }); cyl(.035, .03, .22, 0xffffff, .26, .55, 0, g, 8); break; }
      case 'espresso': { const g = grp(it.x, it.z, it.yaw); box(1.7, .9, .62, C.counter, 0, 0, 0, g); box(1.7, .04, .64, C.wood, 0, .9, 0, g);
        box(1.25, .95, .5, 0x2a2d33, 0, .94, -.04, g, { metalness: .6, roughness: .3 }); box(1.3, .06, .55, 0x9aa4ae, 0, 1.89, -.04, g, { metalness: .7, roughness: .25 });
        const sc = new T.Mesh(new T.PlaneGeometry(1.08, .54), new T.MeshBasicMaterial({ map: tvTex('coffee') })); sc.position.set(0, 1.5, .215); g.add(sc);
        for (const sx of [-.32, .32]) { box(.12, .08, .12, 0x9aa4ae, sx, 1.08, .26, g, { metalness: .7 }); cyl(.06, .05, .09, 0xffffff, sx, .94, .27, g, 12); }
        ball(.03, 0x34d399, .55, 1.12, .22, g, { emissive: 0x10b981 }); break; }
      case 'post': { const g = grp(it.x, it.z, it.yaw); box(3.2, 1.0, .6, 0x1f3a6b, 0, 0, 0, g); box(3.24, .05, .64, 0xf2c230, 0, 1.0, 0, g); box(3.2, .12, .02, 0xf2c230, 0, .7, .305, g);
        box(.5, .32, .02, 0xf2c230, -1.1, .3, .31, g, { emissive: 0x8a6d10, emissiveIntensity: .3 });
        const cab = grp(0, 0, 0, g); cab.position.set(0, 0, -1.5); box(3.4, 1.35, .36, C.shelf, 0, 0, 0, cab);
        for (let r = 0; r < 4; r++) for (let c = 0; c < 9; c++) { box(.32, .26, .02, 0x3a2716, -1.48 + c * .37, .12 + r * .31, .17, cab); if ((r * 9 + c) % 3) box(.22, .14, .02, (r + c) % 4 ? 0xf5f0e6 : 0xf2c230, -1.48 + c * .37, .18 + r * .31, .19, cab); }
        cyl(.22, .26, .55, 0x8a6a3a, -2.1, 0, .1, g, 10); break; }
      case 'board': { const g = grp(it.x, it.z, it.yaw); for (const sx of [-.95, .95]) box(.07, 2.15, .07, C.metal, sx, 0, 0, g); box(2.12, 1.2, .06, 0x111111, 0, .9, 0, g);
        const sc = new T.Mesh(new T.PlaneGeometry(2.0, 1.0), new T.MeshBasicMaterial({ map: tvTex('records') })); sc.position.set(0, 1.5, .035); g.add(sc); break; }
      case 'tv': { const g = grp(it.x, it.z, it.yaw); box(it.w + .1, it.w * .5 + .1, .08, 0x111111, 0, 1.1, 0, g); const sc = new T.Mesh(new T.PlaneGeometry(it.w, it.w * .5), new T.MeshBasicMaterial({ map: tvTex(it.k) })); sc.position.set(0, 1.15 + it.w * .25, .045); g.add(sc); break; }
    }
  }
  function wall(x0, z0, x1, z1, h, kind) {
    const hz = z0 === z1, len = hz ? x1 - x0 : z1 - z0; if (len <= .01) return;
    WALLS.push({ x0, z0, x1, z1 });
    const w = hz ? len : .14, d = hz ? .14 : len, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (kind === 'glass') {
      const m = box(w, h, d, new T.MeshStandardMaterial({ color: C.glass, transparent: true, opacity: .13, roughness: .05, metalness: .4, depthWrite: false }), cx, 0, cz); m.castShadow = false;
      box(hz ? w : .08, .06, hz ? .08 : d, C.metal, cx, h, cz); box(hz ? w : .08, .06, hz ? .08 : d, C.metal, cx, 0, cz);
      const n = Math.max(1, Math.round(len / 2.2)); for (let i = 0; i <= n; i++) { const t = i * len / n; box(.05, h, .05, C.metal, hz ? x0 + t : cx, 0, hz ? cz : z0 + t); }
    } else if (kind === 'ext') {
      box(w, h, d, C.wall, cx, 0, cz);
      const n = Math.floor(len / 2.6); for (let i = 0; i < n; i++) { const t = (i + .5) * len / n; const m = box(hz ? 1.6 : .02, 1.3, hz ? .02 : 1.6, 0x1b3156, hz ? x0 + t : cx + .08, 1.1, hz ? cz + .08 : z0 + t, null, { emissive: 0x0d1d3a }); m.castShadow = false; }
    } else box(w, h, d, C.wall, cx, 0, cz);
  }
  const roomFloors = {};
  const SKY = { pts: [], f: -1 };
  function buildWorld() {
    box(46, .5, 34, C.base, 0, -.6, 0);
    box(40, .1, 2, C.corr, 0, -.1, 0); box(8, .1, 2.4, C.corr, -24, -.1, 0);
    for (const r of ROOMS) {
      roomFloors[r.k] = box(r.x1 - r.x0 - .04, .1, r.z1 - r.z0 - .04, C[r.f], r.cx, -.1, r.cz);
      if (r.f === 'tile') for (let x = r.x0 + .5; x < r.x1; x += 1) box(.02, .012, r.z1 - r.z0 - .1, 0xaab3bb, x, 0, r.cz);
      if (r.f === 'concrete') for (let x = r.x0 + 1; x < r.x1; x += 2) for (let z = r.z0 + 1; z < r.z1; z += 2) if ((x + z) % 4 === 0) box(1.96, .012, 1.96, 0x3d434b, x, 0, z);
      const zb = r.n0 ? r.z0 : r.z1; wall(r.x0, zb, r.x1, zb, r.n0 ? EXT_H : LOW, r.n0 ? 'ext' : 'low');
      const zc = r.n0 ? r.z1 : r.z0; wall(r.x0, zc, r.dx - 1.2, zc, WALL_H, 'glass'); wall(r.dx + 1.2, zc, r.x1, zc, WALL_H, 'glass');
      wall(r.x0, r.z0, r.x0, r.z1, r.x0 === -20 ? (r.n0 ? EXT_H : LOW) : WALL_H, r.x0 === -20 ? (r.n0 ? 'ext' : 'low') : 'glass');
      if (r.x1 === 20) wall(20, r.z0, 20, r.z1, LOW, 'low');
    }
    wall(20, -1, 20, 1, LOW, 'low');
    F.forEach(drawItem);
    buildNav();
    const hemi = new T.HemisphereLight(0x9fbfff, 0x1a1208, .55); scene.add(hemi); SKY.hemi = hemi;
    const d = new T.DirectionalLight(0xffe0b8, 1.05); SKY.sun = d; d.position.set(-18, 30, 14); d.castShadow = true; d.shadow.mapSize.set(2048, 2048);
    Object.assign(d.shadow.camera, { left: -30, right: 30, top: 24, bottom: -24, near: 1, far: 90 }); d.shadow.bias = -.0005; d.shadow.normalBias = .02; scene.add(d);
    for (const [x, z, c, i] of [[-15, -7, 0xffc98a, .9], [1, -7, 0xffc98a, .7], [-3, 7, 0x9fd3ff, .8], [16, 7, 0xffc98a, .9], [-16, 8, 0xffd9a8, .7], [9, -7, 0xffc98a, .6]]) { const p = new T.PointLight(c, i, 14, 2); p.position.set(x, 3.2, z); p.userData.i0 = i; scene.add(p); SKY.pts.push(p); }
    SKY.win = mat(0x1b3156, { emissive: 0x0d1d3a });
  }

  const SKIN = [0xf3cfb3, 0xe0ac86, 0xc68a62, 0x8d5a3b, 0x5c3a24, 0xffdcc2];
  const HAIRC = [0x1d140e, 0x3b2518, 0x6b4226, 0xa8783e, 0xd9b26a, 0x8a2c2c, 0x2a2a2a, 0xb9b9b9];
  const TOPS = { tee: [0x2f3e5c, 0xe8e4da, 0x8b3a3a, 0x3e6b4f, 0x222831, 0xd9a441], shirt: [0xf2f2ee, 0xbcd4ea, 0xe9d9c4, 0xd8e6d0], hoodie: [0x4a4f5a, 0x6b2f3a, 0x2f4a3a, 0x1f2a44, 0x9a9da3], blazer: [0x1f2633, 0x3a3f4a, 0x4a3a2c, 0x23324a], dress: [0x7a2b3b, 0x2b4a6b, 0x3c5a3a, 0x1d1d22, 0xb0603a] };
  const PANTS = [0x2c3e5c, 0x1b1d22, 0xb9a88a, 0x4a4f57, 0x3b4f6b];
  const STYLES = ['tee', 'shirt', 'hoodie', 'blazer', 'dress'];
  const HAIRS = ['short', 'buzz', 'long', 'ponytail', 'bun', 'afro', 'fringe', 'bald', 'long', 'short'];
  // Personnage procédural articulé (hanches, genoux, épaules, coudes) : vêtements, coiffure, accessoires
  // tirés de façon stable de l'identifiant (même agent = même look).
  function person(o) {
    const h = o.seed >>> 0, P = (arr, k) => arr[(h >> k) % arr.length];
    const style = o.style || P(STYLES, 1), hair = o.hair || P(HAIRS, 4), skin = o.skin ?? P(SKIN, 7);
    const hairC = P(HAIRC, 10), top = o.top ?? P(TOPS[style], 13), pants = o.pants ?? P(PANTS, 16), shoe = (h >> 19) % 3 ? 0x1a1a1a : 0xeeeeee;
    const beard = !o.noBeard && style !== 'dress' && (h >> 21) % 4 === 0, glasses = (h >> 23) % 3 === 0;
    const g = new T.Group(); root.add(g);
    const body = new T.Group(); g.add(body);
    const seg = (r1, r2, len, c, parent, y = 0) => { const m = cyl(r1, r2, len, c, 0, -len + y, 0, parent, 10); return m; };
    // jambes : pivot hanche -> cuisse -> pivot genou -> tibia + chaussure
    const legs = [];
    for (const sx of [-1, 1]) {
      const hip = new T.Group(); hip.position.set(sx * .09, .92, 0); body.add(hip);
      seg(.075, .065, .44, style === 'dress' ? skin : pants, hip);
      const knee = new T.Group(); knee.position.y = -.44; hip.add(knee);
      seg(.06, .05, .4, style === 'dress' ? skin : pants, knee);
      box(.11, .07, .22, shoe, 0, -.47, .04, knee);
      legs.push({ hip, knee });
    }
    // bassin + torse
    box(.3, .14, .17, style === 'dress' ? top : pants, 0, .86, 0, body);
    const torso = cyl(.19, .16, .56, top, 0, .94, 0, body, 14); torso.scale.z = .62;
    if (style === 'dress') { const sk = add(new T.CylinderGeometry(.17, .27, .42, 14, 1, true), top, 0, .72, 0, body); sk.material = mat(top, { side: T.DoubleSide }); sk.scale.z = .75; }
    if (style === 'shirt' && (h >> 25) % 2) box(.04, .3, .02, 0x7a1f2b, 0, 1.12, .115, body);
    if (style === 'blazer') { box(.08, .34, .02, 0xf2f2ee, 0, 1.12, .112, body); box(.025, .22, .02, (h >> 26) % 2 ? 0x8a1f2b : 0x1d2a44, 0, 1.18, .122, body); }
    if (style === 'hoodie') { const hd = add(new T.TorusGeometry(.12, .045, 8, 16, Math.PI), top, 0, 1.47, -.06, body); hd.rotation.x = -Math.PI / 2.4; box(.18, .1, .02, top, 0, 1.0, .11, body); }
    // badge du service (lanière)
    if (o.badge) { box(.06, .08, .015, o.badge, .07, 1.2, .118, body, { emissive: o.badge, emissiveIntensity: .35 }); }
    // bras
    const arms = [];
    const sleeveLong = style !== 'tee' && style !== 'dress';
    for (const sx of [-1, 1]) {
      const sh = new T.Group(); sh.position.set(sx * .23, 1.44, 0); body.add(sh);
      seg(.055, .05, .3, style === 'dress' ? skin : top, sh);
      const el = new T.Group(); el.position.y = -.3; sh.add(el);
      seg(.048, .04, .27, sleeveLong ? top : skin, el);
      ball(.045, skin, 0, -.3, 0, el);
      arms.push({ sh, el });
    }
    // cou + tête
    cyl(.05, .055, .09, skin, 0, 1.49, 0, body, 10);
    const head = new T.Group(); head.position.y = 1.68; body.add(head);
    const sk = ball(.115, skin, 0, 0, 0, head); sk.scale.set(.92, 1.08, 1);
    for (const sx of [-1, 1]) { ball(.016, 0x111111, sx * .04, .01, .1, head); ball(.022, skin, sx * .108, 0, 0, head); }
    ball(.02, skin, 0, -.025, .112, head);
    if (beard) { const b = ball(.105, hairC, 0, -.045, .015, head); b.scale.set(.95, .7, .95); }
    if (glasses) { for (const sx of [-1, 1]) { const r = add(new T.TorusGeometry(.028, .006, 6, 14), 0x111111, sx * .042, .012, .108, head); } box(.03, .006, .006, 0x111111, 0, .015, .11, head); }
    const cap = (sy, r = .125) => { const m = ball(r, hairC, 0, .03, -.012, head); m.scale.set(.98, sy, 1.02); return m; };
    if (hair === 'short' || hair === 'fringe' || hair === 'long' || hair === 'ponytail' || hair === 'bun') cap(.82);
    if (hair === 'buzz') cap(.62, .119);
    if (hair === 'fringe') { const f = box(.2, .045, .06, hairC, .02, .055, .085, head); f.rotation.z = -.2; }
    if (hair === 'long') { box(.23, .3, .09, hairC, 0, -.24, -.07, head); }
    if (hair === 'ponytail') { const t = cyl(.035, .02, .2, hairC, 0, -.12, -.14, head, 8); t.rotation.x = .5; }
    if (hair === 'bun') ball(.06, hairC, 0, .1, -.1, head);
    if (hair === 'afro') { const a = ball(.165, hairC, 0, .05, -.02, head); a.scale.set(1, .95, 1); }
    if (o.cap != null) { const c = ball(.13, o.cap, 0, .05, -.005, head); c.scale.set(1, .62, 1.05); box(.2, .02, .13, o.cap, 0, .06, .14, head); }
    // cernes (agent qui travaille la nuit)
    const bags = new T.Group(); head.add(bags); bags.visible = false;
    for (const sx of [-1, 1]) { const b = ball(.022, 0x4b2f4f, sx * .042, -.016, .099, bags); b.scale.set(1.4, .55, .5); }
    // objet porté (colis, lettre), balai à franges + seau pour l'entretien
    const carry = new T.Group(); carry.position.set(0, 1.02, .36); body.add(carry);
    let mop = null, bucket = null;
    if (o.mop) {
      mop = new T.Group(); mop.position.set(.12, 0, .5); g.add(mop);
      const st = cyl(.018, .018, 1.3, 0xc9b28a, 0, 0, 0, mop, 6); st.rotation.x = -.3; st.position.set(0, .62, -.1);
      box(.36, .05, .12, 0xdfe6ea, 0, 0, .05, mop);
      bucket = cyl(.17, .14, .3, 0xf2c230, -.42, 0, -.25, g, 12); bucket.visible = false;
    }
    // accessoire des visiteurs
    if (o.ext) { box(.3, .22, .08, 0x3b2a1a, .3, .55, 0, body); box(.12, .1, .015, o.ext, -.07, 1.2, .118, body, { emissive: o.ext, emissiveIntensity: .5 }); }
    const ring = new T.Mesh(new T.RingGeometry(.36, .48, 32), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .03; g.add(ring);
    return { g, body, legs, arms, head, ring, top: 2.0, bags, carry, mop, bucket };
  }
  // Poses : debout, marche, assis, assis qui tape au clavier
  function pose(m, mode, t) {
    const [L, R] = m.legs, [AL, AR] = m.arms;
    let hl = 0, hr = 0, kl = 0, kr = 0, sl = 0, sr = 0, el = 0, er = 0, by = 0, bz = 0, hy = 0;
    if (mode === 'walk') { const s = Math.sin(t * 9); hl = s * .5; hr = -s * .5; kl = Math.max(0, -s) * .7; kr = Math.max(0, s) * .7; sl = -s * .4; sr = s * .4; el = er = -.25; by = Math.abs(Math.cos(t * 9)) * .03; }
    else if (mode === 'sit' || mode === 'type') { hl = hr = -Math.PI / 2; kl = kr = Math.PI / 2; by = -.42; bz = -.05;
      if (mode === 'type') { sl = sr = -.45; el = -1.05 + Math.sin(t * 14) * .08; er = -1.05 + Math.cos(t * 13) * .08; hy = -.12; } else { sl = sr = -.15; el = er = -.9; } }
    else if (mode === 'mop') { sl = -.75 + Math.sin(t * 5) * .2; sr = -.55 + Math.sin(t * 5) * .2; el = er = -.5; if (m.mop) m.mop.rotation.y = Math.sin(t * 5) * .45; }
    else { sl = sr = .05; el = er = -.08; }
    if (mode !== 'mop' && m.mop) m.mop.rotation.y = 0;
    if (m.carry && m.carry.children.length) { sl = sr = -1.0; el = er = -.6; }
    L.hip.rotation.x = hl; R.hip.rotation.x = hr; L.knee.rotation.x = kl; R.knee.rotation.x = kr;
    AL.sh.rotation.x = sl; AR.sh.rotation.x = sr; AL.el.rotation.x = el; AR.el.rotation.x = er;
    AL.sh.rotation.z = -.06; AR.sh.rotation.z = .06;
    m.body.position.set(0, by, bz); m.head.rotation.x = hy;
  }
  const lab = $('#labels'); let L = [];
  function mkLabel(fn, obj, p) { const el = document.createElement('div'); el.className = 'lb'; lab.appendChild(el); const o = { el, fn, last: '', obj, p }; L.push(o); return o; }
  function mkEntMesh(e) {
    const a = e.a, h = hash(a.id);
    const col = new T.Color(DEPC[deptOf(a)] || '#60a5fa'); if (!isSession(a)) col.offsetHSL(0, -.15, .12);
    e.m = person({ seed: h, badge: col.getHex() });
    if (!isSession(a)) e.m.g.scale.setScalar(.95);
    e.m.g.userData.ent = e;
    e.lb = mkLabel(() => entHTML(e), e);
  }
  function entHTML(e) {
    const a = e.a, s = st(a), ko = testsKo(a);
    if (isSession(a) || sel === e.id || hov === e.id || a.status === 'waiting') {
      const what = a.status === 'waiting' ? 'attend ta réponse' : ko ? 'tests en échec' : e.path.length ? 'se déplace' : (a.lastAction || s[0]);
      return `<div class="pl${a.status === 'waiting' ? ' w' : ko ? ' ko' : ''}" style="--c:${ko ? '#f87171' : s[1]}"><i></i>${esc(trunc(label(a), 22))} · ${esc(trunc(what, 28))}</div>`;
    }
    return '';
  }
  function mkVisitorMesh(v) { v.m = person({ seed: hash(v.id), style: 'blazer', ext: 0xa3e635 }); v.lb = mkLabel(() => `<div class="ex">${esc(v.name)}</div>`, v); }
  // toi, au bureau de direction
  let bossM;
  function mkBoss() { bossM = person({ seed: 7, style: 'blazer', hair: 'short', badge: 0xf5c542, noBeard: true }); bossM.g.position.set(BOSS.x, 0, BOSS.z); pose(bossM, 'type', 0); mkLabel(() => { const n = [...state.agents.values()].filter((a) => a.status === 'waiting').length; return `<div class="boss">Toi${n ? ' · ' + n + (n > 1 ? ' agents t\'attendent' : ' agent t\'attend') : ''}</div>`; }, null, new T.Vector3(BOSS.x, 1.75, BOSS.z)); }

  const W0 = innerWidth, H0 = innerHeight;
  const cam = new T.PerspectiveCamera(34, W0 / H0, .5, 400); cam.position.set(20, 36, 42);
  const ctl = new T.OrbitControls(cam, canvas); ctl.enableDamping = true; ctl.target.set(1, 0, 1); ctl.maxPolarAngle = 1.3; ctl.minDistance = 12; ctl.maxDistance = 110; ctl.update();
  buildWorld(); mkBoss();
  for (const r of ROOMS) mkLabel(() => { const n = [...ents.values()].filter((e) => !e.path.length && roomAt(e.x, e.z) === r).length; return `<div class="rl">${r.n}${n ? ' · ' + n : ''}</div>`; }, null, new T.Vector3(r.cx, .1, r.n0 ? r.z0 + 1.1 : r.z1 - .8));
  for (const e of ents.values()) if (!e.m) mkEntMesh(e);

  /* ------------------------------------------------------------ vie du bureau : personnel, effets, sons */
  const sfx = (() => {
    let ac = null, armed = false;
    const on = () => armed && store.get('office.sound') !== '0' && !tl.on;
    const ctx = () => {
      if (!armed) return null;
      if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    };
    function tone(f, t0, d, type = 'sine', vol = .16, f2) {
      const a = ctx(); if (!a) return;
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + t0;
      o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.linearRampToValueAtTime(f2, t + d);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d + .05);
    }
    let lastDing = 0;
    return {
      unlock() { armed = true; if (on()) ctx(); },
      ding() { if (!on() || performance.now() - lastDing < 1500) return; lastDing = performance.now(); tone(659, 0, .7); tone(523, .38, 1.0); },
      bell() { if (!on()) return; [0, .2, .4].forEach((d) => tone(1568, d, .8, 'triangle', .1)); },
      pop() { if (!on()) return; for (let i = 0; i < 6; i++) tone(420 + Math.random() * 800, i * .06, .14, 'square', .04); },
      alarm() { if (!on()) return; for (let i = 0; i < 10; i++) tone(i % 2 ? 660 : 880, i * .3, .28, 'sawtooth', .05); },
    };
  })();
  // le navigateur n'autorise le son qu'après un premier geste (clic, touche)
  addEventListener('pointerdown', () => sfx.unlock(), { capture: true });
  addEventListener('keydown', () => sfx.unlock(), { capture: true });

  const toastEl = $('#toast'); let toastT = 0;
  function toast(html, cls) { toastEl.innerHTML = html; toastEl.className = 'show ' + (cls || ''); clearTimeout(toastT); toastT = setTimeout(() => { toastEl.className = ''; }, 4500); }

  // --- particules : confettis, fumée, étincelles
  const parts = [];
  const smokeTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const r = g.createRadialGradient(32, 32, 2, 32, 32, 30); r.addColorStop(0, 'rgba(210,210,215,.9)'); r.addColorStop(1, 'rgba(120,120,128,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(cv); })();
  const CONF = [0xf87171, 0xfbbf24, 0x34d399, 0x60a5fa, 0xa78bfa, 0xf472b6, 0xffffff];
  const confGeo = new T.PlaneGeometry(.12, .07);
  function confetti(x, y, z, n = 90, colors = CONF, spread = 2.2) {
    for (let i = 0; i < n && parts.length < 600; i++) {
      const m = new T.Mesh(confGeo, new T.MeshBasicMaterial({ color: colors[i % colors.length], side: T.DoubleSide, transparent: true }));
      m.position.set(x, y, z); root.add(m);
      const a = Math.random() * Math.PI * 2, s = Math.random() * spread;
      parts.push({ m, k: 'conf', vx: Math.cos(a) * s, vy: 3 + Math.random() * 3.5, vz: Math.sin(a) * s, r: Math.random() * 9, life: 3.5 + Math.random() * 1.5 });
    }
  }
  function puff(x, y, z) {
    if (parts.length > 600) return;
    const m = new T.Sprite(new T.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: .75, color: 0x8b8f99 }));
    m.position.set(x + (Math.random() - .5) * .2, y, z + (Math.random() - .5) * .2); m.scale.setScalar(.35); root.add(m);
    parts.push({ m, k: 'smoke', vx: (Math.random() - .5) * .15, vy: .7, vz: (Math.random() - .5) * .15, life: 2.6, l0: 2.6 });
  }
  function stepParts(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.life -= dt;
      if (p.life <= 0) { root.remove(p.m); p.m.material.dispose(); parts.splice(i, 1); continue; }
      if (p.k === 'conf') { p.vy -= 6 * dt; if (p.m.position.y < .05) { p.vy = 0; p.vx *= .8; p.vz *= .8; } p.m.rotation.x += p.r * dt; p.m.rotation.y += p.r * .7 * dt; if (p.life < 1) p.m.material.opacity = p.life; }
      else { const k = 1 - p.life / p.l0; p.m.scale.setScalar(.35 + k * 1.1); p.m.material.opacity = .75 * (1 - k); }
      p.m.position.x += p.vx * dt; p.m.position.y = Math.max(.04, p.m.position.y + p.vy * dt); p.m.position.z += p.vz * dt;
    }
  }

  // --- objets posés : colis sur les bureaux, courrier chez toi, papiers à ramasser, gâteau du pot
  const props = [];
  function deskOf(seat) { const s = Math.sin(seat.yaw), c = Math.cos(seat.yaw); return { x: seat.x + s * .85, z: seat.z + c * .85, s, c }; }
  function parcel(seat) {
    const d = deskOf(seat), g = grp(d.x + d.c * .5, d.z - d.s * .5, seat.yaw + .3);
    box(.32, .22, .26, 0xb98b52, 0, .74, 0, g); box(.33, .012, .06, 0xe8d9b0, 0, .96, 0, g);
    props.push({ g, until: Date.now() + 30000 });
  }
  const letters = new Map();
  function letterOnDesk(id) {
    if (letters.has(id)) return;
    const n = letters.size, g = grp(-13.95 + (n % 2) * .08, -9.25, (n * .37) % .6 - .3);
    box(.24, .012, .16, n % 3 ? 0xf5f0e6 : 0xf2c230, 0, .75 + n * .014, 0, g);
    letters.set(id, g);
  }
  function letterDone(id) { const g = letters.get(id); if (g) { root.remove(g); letters.delete(id); } }
  function mess(seat) {
    const d = deskOf(seat), g = grp(d.x, d.z, 0);
    for (let i = 0; i < 3; i++) ball(.05, 0xf1f1ec, (i - 1) * .35 + d.c * .2, .78, (i % 2 - .5) * .2, g);
    cyl(.045, .04, .11, 0xffffff, -d.c * .45, .74, d.s * .45, g, 10);
    const pr = { g, until: Infinity, seat }; props.push(pr); return pr;
  }
  let cake = null;
  function stepProps() {
    const now = Date.now();
    for (let i = props.length - 1; i >= 0; i--) if (props[i].until < now) { root.remove(props[i].g); props.splice(i, 1); }
    if (cake && cake.until < now) { root.remove(cake.g); cake = null; }
  }

  // --- personnel : agents d'entretien, livreurs, facteur
  const npcs = [];
  const UNI = {
    cleaner: { style: 'tee', top: 0x2f7d74, pants: 0x2f7d74, mop: true, n: 'Entretien', sp: 1.6 },
    courier: { style: 'tee', top: 0x7a4a22, pants: 0x4a3220, cap: 0x7a4a22, n: 'Livreur', sp: 3.1 },
    postman: { style: 'shirt', top: 0xf2c230, pants: 0x1f3a6b, cap: 0x1f3a6b, n: 'Facteur', sp: 2.7 },
  };
  function mkNpc(kind, x, z, yaw, seed) {
    const u = UNI[kind];
    const n = { id: kind + seed, kind, x, z, yaw: yaw || 0, path: [], steps: [], queue: [], wait: 0, act: null, sp: u.sp, name: u.n };
    n.m = person({ seed: hash(kind) + seed * 7919, style: u.style, top: u.top, pants: u.pants, cap: u.cap, mop: u.mop, noBeard: kind === 'postman' });
    n.m.ring.visible = false; n.m.g.userData.npc = n;
    n.lb = mkLabel(() => (hovN === n.id ? `<div class="np">${esc(n.name)}${n.note ? ' · ' + esc(n.note) : ''}</div>` : ''), n);
    npcs.push(n); return n;
  }
  function dropNpc(n) { root.remove(n.m.g); n.lb.el.remove(); n.lb.dead = true; npcs.splice(npcs.indexOf(n), 1); }
  function goTo(n, p) { n.path = nav(n.x, n.z, p); }
  function holding(n, what) {
    n.m.carry.clear();
    if (what === 'box') { box(.4, .3, .32, 0xb98b52, 0, -.15, 0, n.m.carry); box(.41, .015, .08, 0xe8d9b0, 0, .15, 0, n.m.carry); }
    if (what === 'letter') { const l = box(.26, .17, .02, 0xf5f0e6, 0, -.05, 0, n.m.carry); l.rotation.x = -.4; }
  }
  // un job = une liste d'étapes : { go }, { wait, act }, { fn }
  function runNpc(n, dt) {
    if (n.path.length) { step(n, dt, n.sp); return 'walk'; }
    if (n.wait > 0) { n.wait -= dt; return n.act || 'stand'; }
    n.act = null; if (n.m.bucket) n.m.bucket.visible = false;
    let s = n.steps.shift();
    if (!s && n.queue.length) { n.steps = n.queue.shift()(n) || []; s = n.steps.shift(); }
    if (!s) { idleNpc(n); return 'stand'; }
    if (s.go) { goTo(n, s.go); if (s.go.yaw !== undefined) n.path[n.path.length - 1].yaw = s.go.yaw; }
    if (s.wait) { n.wait = s.wait; n.act = s.act; if (s.act === 'mop' && n.m.bucket) n.m.bucket.visible = true; }
    if (s.fn) s.fn(n);
    return 'stand';
  }
  function idleNpc(n) {
    if (n.kind === 'cleaner') { const [x, z] = CLEAN_PTS[Math.floor(Math.random() * CLEAN_PTS.length)]; n.note = 'fait le ménage'; n.steps = [{ go: { x: x + (Math.random() - .5), z: z + (Math.random() - .5) * .4 } }, { wait: 4 + Math.random() * 5, act: 'mop' }]; }
    else if (n.kind === 'postman') { n.note = 'au guichet'; if (Math.hypot(n.x - POST.x, n.z - POST.z) > .1) n.steps = [{ go: POST }]; else { n.yaw = POST.yaw; n.wait = 1; } }
    else if (n.kind === 'courier') dropNpc(n);
  }
  const standBy = (seat) => ({ x: seat.x + Math.cos(seat.yaw) * .95, z: seat.z - Math.sin(seat.yaw) * .95, yaw: seat.yaw - Math.PI / 2 });
  const OUT = { x: -29, z: .3 };
  let couriersAt = new Map();
  function courierTo(e, file) {
    if (!e || !e.seat || npcs.filter((n) => n.kind === 'courier').length >= 3) return;
    if (Date.now() - (couriersAt.get(e.id) || 0) < 25000) return;
    couriersAt.set(e.id, Date.now());
    const n = mkNpc('courier', -28.5, .3, Math.PI / 2, Math.floor(Math.random() * 1e6));
    n.note = 'colis pour ' + trunc(label(e.a), 16); holding(n, 'box');
    n.steps = [{ go: standBy(e.seat) }, { wait: .8 }, { fn: () => { holding(n, null); if (e.seat) parcel(e.seat); } }, { wait: .6 }, { go: OUT }];
    log('📦 Livraison pour ' + label(e.a) + (file ? ' : ' + file : ''));
  }
  let postman = null;
  function postTo(e, name) {
    if (!postman) return;
    postman.queue.push(() => {
      const seat = e.seat; if (!seat || !ents.has(e.id)) return [];
      postman.note = 'courrier pour ' + trunc(label(e.a), 16); holding(postman, 'letter');
      return [{ go: standBy(seat) }, { wait: .8 }, { fn: () => { holding(postman, null); if (ents.has(e.id)) confetti(seat.x, 1.4, seat.z, 8, [0xf5f0e6, 0xf2c230], .6); } }, { go: POST }];
    });
    log('✉️ Le facteur apporte un message (' + name + ') à ' + label(e.a));
  }
  function postToBoss(a) {
    if (!postman) return;
    postman.queue.push(() => {
      const cur = state.agents.get(a.id); if (!cur || cur.status !== 'waiting') return [];
      postman.note = 'lettre de ' + trunc(label(cur), 16) + ' pour toi'; holding(postman, 'letter');
      const p = { x: -13.2, z: -8.6 }; p.yaw = Math.atan2(BOSS.x - p.x, BOSS.z - p.z);
      return [{ go: p }, { wait: .7 }, { fn: () => { holding(postman, null); const c = state.agents.get(a.id); if (c && c.status === 'waiting') letterOnDesk(a.id); } }, { wait: .4 }, { go: POST }];
    });
  }
  function cleanDesk(e) {
    const c = npcs.filter((n) => n.kind === 'cleaner'), seat = e.seat; if (!seat || !c.length) return;
    const pr = mess(seat), n = c.reduce((b, x) => (x.queue.length < b.queue.length ? x : b));
    n.queue.push(() => { n.note = 'range le bureau de ' + trunc(label(e.a), 14); return [{ go: standBy(seat) }, { wait: 5, act: 'mop' }, { fn: () => { pr.until = 0; } }]; });
  }

  // --- événements : réactions aux sessions
  const MERGE_RE = /\bgh\s+pr\s+merge\b|\bgit\s+merge\b/i, RMRF_RE = /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|-r\s+-f|-f\s+-r)\b/i;
  let alarmUntil = 0;
  function party(e) {
    const until = Date.now() + 22000, team = [...ents.values()].filter((x) => x.a.sessionId === e.a.sessionId || x.a.id === e.a.sessionId);
    const idle = [...ents.values()].filter((x) => !team.includes(x) && isSession(x.a) && x.a.status === 'idle').slice(0, 4);
    for (const x of [...team, ...idle]) { x.partyUntil = until; x.tk = null; retarget(x, false); }
    confetti(e.x, 2.2, e.z, 70); setTimeout(() => confetti(14.6, 2.6, 4.6, 160, CONF, 3), 2500);
    if (cake) root.remove(cake.g);
    const g = grp(14.6, 4.6, 0); cyl(.32, .32, .22, 0xf8d7e3, 0, .79, 0, g, 20); cyl(.33, .33, .04, 0xf472b6, 0, 1.0, 0, g, 20);
    for (let i = 0; i < 5; i++) { const a = i * 1.26; cyl(.012, .012, .12, 0xffffff, Math.cos(a) * .2, 1.04, Math.sin(a) * .2, g, 6); ball(.02, 0xffc04d, Math.cos(a) * .2, 1.19, Math.sin(a) * .2, g, { emissive: 0xffa500, emissiveIntensity: 2 }); }
    cake = { g, until };
    sfx.pop(); toast('🎉 <b>' + esc(label(e.a)) + '</b> a mergé une PR : pot à la cantine !', 'party');
    log('🎉 ' + label(e.a) + ' a mergé une PR : pot à la cantine');
  }
  function fireAlarm(e, cmd) {
    alarmUntil = Date.now() + 6000; sfx.alarm();
    toast('🚨 <b>rm -rf</b> chez ' + esc(label(e ? e.a : { project: '?' , kind: 'session' })) + (cmd ? ' : <code>' + esc(trunc(cmd, 40)) + '</code>' : ''), 'alarm');
    log('🚨 Alarme incendie : rm -rf chez ' + (e ? label(e.a) : '?'));
  }
  function lifeOnLog(en) {
    const host = ents.get(en.agentId) || ents.get(en.sessionId);
    const cmd = en.tool === 'Bash' && en.params && typeof en.params.cmd === 'string' ? en.params.cmd : '';
    if (cmd && MERGE_RE.test(cmd) && host) party(host);
    if (cmd && RMRF_RE.test(cmd)) fireAlarm(host, cmd);
    if ((en.tool === 'Write' || en.tool === 'NotebookEdit') && host) courierTo(host, en.params && typeof en.params.file === 'string' ? en.params.file : '');
  }
  function lifeOnAgent(a, prev, e) {
    if (a.status === 'waiting' && prev.status !== 'waiting') { sfx.ding(); postToBoss(a); }
    if (a.status !== 'waiting' && prev.status === 'waiting') letterDone(a.id);
    const pa = a.tests && a.tests.passAt, pp = prev.tests && prev.tests.passAt;
    if (pa && pa !== pp && e) { sfx.bell(); confetti(e.x, 2.3, e.z, 40, [0x34d399, 0x86efac, 0xffffff], 1.2); log('🔔 Tests au vert chez ' + label(a)); }
    if (isSession(a) && a.status === 'done' && prev.status !== 'done' && e) cleanDesk(e);
  }
  // fichiers touchés (cumul local, au-delà des 15 dernières actions gardées par le serveur)
  function trackFiles(e) {
    const a = e.a; if (!a.actions) return;
    e.files = e.files || new Map();
    let mx = e.ft || 0;
    for (const x of a.actions) {
      if (!(x.t > (e.ft || 0))) continue; mx = Math.max(mx, x.t);
      const f = x.params && typeof x.params.file === 'string' ? x.params.file : null; if (!f) continue;
      const w = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(x.tool), r = x.tool === 'Read';
      if (!w && !r) continue;
      const o = e.files.get(f) || { e: 0, r: 0, t: 0 }; if (w) o.e++; else o.r++; o.t = Math.max(o.t, x.t); e.files.set(f, o);
    }
    e.ft = mx;
  }

  // --- jour / nuit (heure locale)
  const lerp = (a, b, k) => a + (b - a) * k, cl = new T.Color(), c2 = new T.Color();
  function daylight() {
    const m = store.get('office.sky') || 'auto';
    if (m === 'day') return 1; if (m === 'night') return 0;
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
    return Math.max(0, Math.min(1, Math.min(h - 6.5, 20.5 - h)));
  }
  function applySky(force) {
    const f = daylight(); if (!force && Math.abs(f - SKY.f) < .01) return; SKY.f = f;
    scene.background.copy(cl.set(0x0b111c).lerp(c2.set(0x2c4466), f)); scene.fog.color.copy(scene.background);
    SKY.hemi.intensity = lerp(.55, 1.05, f); SKY.hemi.color.copy(cl.set(0x9fbfff).lerp(c2.set(0xdfeaff), f));
    SKY.sun.intensity = lerp(1.05, 1.7, f); SKY.sun.color.copy(cl.set(0xffe0b8).lerp(c2.set(0xfff6e6), f));
    const h = new Date().getHours() + new Date().getMinutes() / 60, az = (h - 13) / 12 * Math.PI;
    if (f > 0) SKY.sun.position.set(-26 * Math.sin(az) - 4, 30, 14 + 6 * Math.cos(az)); else SKY.sun.position.set(-18, 30, 14);
    for (const p of SKY.pts) p.intensity = p.userData.i0 * lerp(1, .45, f);
    SKY.win.color.copy(cl.set(0x1b3156).lerp(c2.set(0x8fc3ec), f)); SKY.win.emissive.copy(cl.set(0x0d1d3a).lerp(c2.set(0x2b5d8a), f));
    ren.toneMappingExposure = lerp(1.35, 1.12, f);
    $('#skyi').textContent = f > .5 ? '☀' : f > 0 ? '⛅' : '☾';
    $('#skyi').title = f > .5 ? 'Jour (heure locale)' : f > 0 ? 'Lever / coucher du soleil' : 'Nuit (heure locale)';
  }
  const nightNow = () => { const h = new Date().getHours(); return h >= 22 || h < 6; };

  // --- rejeu de la journée (échantillons gardés dans le navigateur)
  const TL_EVERY = window.OFFICE_REPLAY ? 4000 : 30000, tlMem = [];
  const tlKey = () => 'office.tl.' + localDay();
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('office.tl.') && k !== tlKey()) localStorage.removeItem(k); } } catch {}
  const tlRow = (a) => [a.id, isSession(a) ? 1 : 0, a.sessionId || '', isSession(a) ? a.project : a.subagentType || '', a.status];
  function tlPush(arr, rows) {
    const last = arr[arr.length - 1];
    if (last && JSON.stringify(last.a) === JSON.stringify(rows)) return false;
    arr.push({ t: Date.now(), a: rows }); if (arr.length > 2500) arr.splice(0, arr.length - 2500); return true;
  }
  function tlSample() {
    if (tl.on) return;
    const live = [...state.agents.values()].filter((a) => a.status !== 'done');
    tlPush(tlMem, live.map(tlRow));
    if (window.OFFICE_REPLAY) return;
    const real = live.filter((a) => !a.demo).map(tlRow);
    let arr = []; try { arr = JSON.parse(store.get(tlKey()) || '[]'); } catch {}
    if (!real.length && !arr.length) return;
    if (tlPush(arr, real)) { try { localStorage.setItem(tlKey(), JSON.stringify(arr)); } catch { arr.splice(0, arr.length >> 1); store.set(tlKey(), JSON.stringify(arr)); } }
  }
  function tlAgents(fr) {
    return fr.a.map(([id, s, sid, name, status]) => (s ? { id, kind: 'session', sessionId: id, project: name, status, actions: [], subagents: [] }
      : { id, kind: 'subagent', sessionId: sid, project: (fr.a.find((x) => x[0] === sid) || [])[3] || '', subagentType: name, status, actions: [] }));
  }
  function tlOpen() {
    let fr = []; try { fr = JSON.parse(store.get(tlKey()) || '[]'); } catch {}
    if (state.demo || window.OFFICE_REPLAY || fr.length < 2) fr = tlMem.length >= 2 ? tlMem.slice() : fr;
    if (fr.length < 2) { toast('Pas encore assez d\'historique aujourd\'hui : le bureau note qui fait quoi toutes les 30 s, reviens un peu plus tard.'); return; }
    tl.saved = { agents: [...state.agents.values()], usage: state.usage, demo: state.demo };
    tl.on = true; tl.frames = fr; tl.play = true; tl.acc = 0;
    $('#tl').hidden = false; $('#tlr').max = fr.length - 1; document.body.classList.add('tl');
    tlSeek(0);
  }
  function tlSeek(i) { tl.i = i; applySnapshot({ agents: tlAgents(tl.frames[i]), usage: tl.saved.usage, demo: tl.saved.demo }); tlUI(); }
  function tlStep() {
    const next = tlAgents(tl.frames[tl.i]), ids = new Set(next.map((a) => a.id));
    for (const a of [...state.agents.values()]) if (!ids.has(a.id)) onRemove({ id: a.id });
    for (const a of next) { const p = state.agents.get(a.id); if (!p || p.status !== a.status) onAgent(a); }
    tlUI();
  }
  function tlClose() { tl.on = false; tl.play = false; $('#tl').hidden = true; document.body.classList.remove('tl'); applySnapshot(tl.saved); }
  function tlUI() {
    const fr = tl.frames[tl.i]; if (!fr) return;
    $('#tlr').value = tl.i; $('#tlt').textContent = hhmmss(fr.t).slice(0, 5);
    $('#tlp').textContent = tl.play ? '❚❚' : '▶'; $('#tlp').setAttribute('aria-label', tl.play ? 'Pause' : 'Lecture');
    document.querySelectorAll('#tl [data-sp]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.sp === tl.speed)));
  }
  $('#tlb').addEventListener('click', () => (tl.on ? tlClose() : tlOpen()));
  $('#tlx').addEventListener('click', tlClose);
  $('#tlp').addEventListener('click', () => { if (tl.i >= tl.frames.length - 1) tlSeek(0); tl.play = !tl.play; tlUI(); });
  $('#tlr').addEventListener('input', (ev) => { tl.play = false; tlSeek(+ev.target.value); });
  $('#tl').addEventListener('click', (ev) => { const b = ev.target.closest('[data-sp]'); if (b) { tl.speed = +b.dataset.sp; tlUI(); } });

  // --- réglages
  const setP = $('#set');
  $('#setb').addEventListener('click', () => { setP.hidden = !setP.hidden; $('#setb').setAttribute('aria-expanded', String(!setP.hidden)); });
  $('#snd').checked = store.get('office.sound') !== '0';
  $('#snd').addEventListener('change', (ev) => { store.set('office.sound', ev.target.checked ? '1' : '0'); if (ev.target.checked) { sfx.unlock(); sfx.ding(); } });
  $('#sky').value = store.get('office.sky') || 'auto';
  $('#sky').addEventListener('change', (ev) => { store.set('office.sky', ev.target.value); applySky(true); });
  $('#bud').value = budget();
  $('#bud').addEventListener('change', (ev) => { const v = parseFloat(ev.target.value); if (v > 0) store.set('office.budget', String(v)); ev.target.value = budget(); tvs.forEach(drawTV); hud(); });
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { if (!setP.hidden) { setP.hidden = true; $('#setb').setAttribute('aria-expanded', 'false'); $('#setb').focus(); } else if (tl.on) tlClose(); } });

  // personnel présent dès l'ouverture
  postman = mkNpc('postman', POST.x, POST.z, POST.yaw, 1);
  mkNpc('cleaner', 16.5, -8, 0, 1); mkNpc('cleaner', -4, 7.3, 0, 2);
  mkLabel(() => '<div class="rl post">La Poste</div>', null, new T.Vector3(-19.5, 1.95, 9.4));
  mkLabel(() => '<div class="rl">Records</div>', null, new T.Vector3(-13.4, 2.35, 5.6));
  mkLabel(() => '<div class="rl">Café</div>', null, new T.Vector3(18.6, 2.2, 1.5));
  const alarmL = new T.PointLight(0xff2a2a, 0, 70, 1.1); alarmL.position.set(-2, 7, 0); scene.add(alarmL);
  const beaconM = new T.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0xff2020, emissiveIntensity: 0 });
  for (const x of [-18, -6, 6, 18]) add(new T.SphereGeometry(.14, 12, 8), beaconM, x, 2.45, 0);
  applySky(true);
  setInterval(() => applySky(false), 5000);
  setTimeout(tlSample, 3000); setInterval(tlSample, TL_EVERY);

  /* ------------------------------------------------------------ HUD */
  function setHTML(el, h) { if (el._h !== h) { el.innerHTML = h; el._h = h; } }
  function kpis() {
    const all = [...state.agents.values()], ss = all.filter((a) => isSession(a) && a.status !== 'done'), subs = all.filter((a) => !isSession(a) && a.status !== 'done');
    const w = all.filter((a) => a.status === 'waiting').length, u = usage();
    const g = (p) => (p == null ? '' : `<div class="g"><i class="${p >= 80 ? 'hot' : ''}" style="width:${Math.min(100, p).toFixed(0)}%"></i></div>`);
    const five = u && u.five ? u.five.pct : null, seven = u && u.seven ? u.seven.pct : null;
    const items = [
      ['Sessions actives', ss.length], ['Sous-agents', subs.length], ['T\'attendent', w, w ? 'warn' : ''],
      ['Jetons aujourd\'hui', fmtTok(u && u.today && u.today.tokens ? u.today.tokens.total : null)], ['Coût du jour', u && u.today && u.today.costUsd != null ? u.today.costUsd.toFixed(2).replace('.', ',') + ' $' : '—', '', u && u.today && u.today.costUsd != null ? g(u.today.costUsd / budget() * 100) : ''],
      ['Limite 5 h', five == null ? '—' : Math.round(five) + ' %', '', g(five)], ['Limite 7 jours', seven == null ? '—' : Math.round(seven) + ' %', '', g(seven)],
    ];
    return items.map(([l, v, c, extra]) => `<div class="kp ${c || ''}"><b>${v}</b><span>${l}</span>${extra || ''}</div>`).join('');
  }
  function detailHead() {
    const e = sel && ents.get(sel);
    if (!e) return `<div class="card"><h3>Détail agent</h3><p class="muted">Clique sur un agent dans le bureau, ou dans la liste, pour voir sa mission, ses dernières actions et ses jetons.</p></div>`;
    const a = e.a, d = deptOf(a);
    const opts = Object.entries(DEPTS).map(([k, n]) => `<option value="${k}"${k === d ? ' selected' : ''}>${n}</option>`).join('');
    return `<div class="card" style="--c:${DEPC[d]}"><h3>Détail agent ${isSession(a) ? `<label><span class="muted" style="font-size:12px">Service </span><select id="dept" aria-label="Service">${opts}</select></label>` : `<em>${esc(DEPTS[d])}</em>`}</h3>
      <div class="who"><div class="av">${esc((label(a)[0] || '?').toUpperCase())}</div><div><b>${esc(label(a))}</b><span>${isSession(a) ? 'Session Claude Code' : 'Sous-agent de ' + esc(state.agents.get(a.sessionId)?.project || '?')}</span></div></div><div id="ddyn"></div></div>`;
  }
  const TICON = { Read: '📖', Edit: '✏️', MultiEdit: '✏️', Write: '📝', NotebookEdit: '📝', Bash: '⌨️', Grep: '🔎', Glob: '🔎', LS: '🔎', WebSearch: '🌐', WebFetch: '🌐', Task: '🤝', Agent: '🤝', SendMessage: '📨', TodoWrite: '🗒️', Prompt: '💬', Stop: '☕', Notification: '🔔', SessionStart: '🚪', Skill: '🧩' };
  const ticon = (t) => TICON[t] || (String(t || '').startsWith('mcp__') ? '🔌' : '•');
  const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? 'il y a ' + s + ' s' : s < 3600 ? 'il y a ' + Math.round(s / 60) + ' min' : 'à ' + hhmmss(t).slice(0, 5); };
  function detailDyn() {
    const e = sel && ents.get(sel); if (!e) return '';
    const a = e.a, s = st(a), tok = a.tokens, room = roomAt(e.x, e.z);
    const mission = isSession(a) ? a.lastPrompt : a.description || a.prompt;
    const now = a.status === 'waiting' ? (a.waiting && a.waiting.message) || 'Attend ta réponse' : a.lastAction || s[0];
    const files = e.files ? [...e.files.entries()].sort((x, y) => y[1].t - x[1].t).slice(0, 8) : [];
    const subs = isSession(a) ? [...state.agents.values()].filter((x) => !isSession(x) && x.sessionId === a.id && x.status !== 'done') : [];
    return `<span class="pill" style="--c:${s[1]}"><i></i>${s[0]}</span>${testsKo(a) ? ' <span class="pill" style="--c:#f87171"><i></i>Tests en échec</span>' : ''}${e.nightWork ? ' <span class="pill" style="--c:#a78bfa"><i></i>Bosse de nuit</span>' : ''}
      <p class="lbl">En ce moment</p><p class="now${a.status === 'waiting' ? ' wait' : ''}">${esc(trunc(now, 220))}${a.lastActionAt ? `<small>${ago(a.lastActionAt)}</small>` : ''}</p>
      ${mission ? `<p class="lbl">Mission</p><p class="txt">${esc(trunc(mission, 160))}</p>` : ''}
      <div class="stats"><div><b>${fmtTok(tok ? tok.total : null)}</b><span>jetons</span></div><div><b>${esc(tok && tok.model ? tok.model.replace(/^claude-/, '') : '—')}</b><span>modèle</span></div><div><b>${esc(room ? room.n : 'Couloir')}</b><span>pièce</span></div></div>
      ${isSession(a) ? `<p class="muted">${(a.subagents || []).length} sous-agent(s) · ${a.toolCount || 0} outils utilisés${a.startedAt ? ' · au bureau depuis ' + dur(Date.now() - a.startedAt) : ''}</p>` : ''}
      ${window.LOTRNative && window.LOTRNative.focusSession && isSession(a) && !a.demo ? `<button class="btn go" type="button" data-focus="${esc(a.id)}">Aller à cette session</button>` : ''}
      ${subs.length ? `<p class="lbl">Son équipe</p><div class="team">${subs.map((x) => `<button type="button" data-id="${esc(x.id)}" style="--c:${st(x)[1]}"><i></i>${esc(trunc(label(x), 18))}</button>`).join('')}</div>` : ''}
      ${(a.actions || []).length ? `<p class="lbl">Fil de pensée</p><ol class="stream">${a.actions.slice(0, 12).map((x) => `<li><span class="ti" aria-hidden="true">${ticon(x.tool)}</span><span>${esc(x.text)}${x.who ? ` <em>${esc(x.who)}</em>` : ''}</span><time>${hhmmss(x.t).slice(0, 5)}</time></li>`).join('')}</ol>` : ''}
      ${files.length ? `<p class="lbl">Fichiers touchés <em>${e.files.size}</em></p><ul class="files">${files.map(([f, o]) => `<li><span class="${o.e ? 'ed' : 'rd'}">${o.e ? 'modifié' : 'lu'}</span><code>${esc(trunc(f, 34))}</code>${o.e > 1 ? `<small>×${o.e}</small>` : ''}</li>`).join('')}</ul>` : ''}`;
  }
  function recCard() {
    const R = records();
    const row = (ic, l, r, v) => `<div class="rec"><span aria-hidden="true">${ic}</span><div><b>${esc(r ? trunc(r.n, 22) : '—')}</b><span>${l}</span></div><em>${r ? v(r.v) : ''}</em></div>`;
    return `<div class="card"><h3>Records du jour <em>tableau à l'accueil</em></h3>${row('🏆', 'Employé du mois (jetons)', R.emp, fmtTok)}${row('🔧', 'Plus gros refacto (éditions)', R.ref, String)}${row('⏱', 'Plus longue session', R.long, dur)}</div>`;
  }
  function liveList() {
    const busy = [...state.agents.values()].filter((a) => a.status !== 'done' && a.status !== 'idle').sort((x, y) => (x.status === 'waiting' ? -1 : 0) - (y.status === 'waiting' ? -1 : 0) || (y.lastActionAt || 0) - (x.lastActionAt || 0)).slice(0, 8);
    return `<div class="card"><h3>Travail en direct <em>${busy.length} en cours</em></h3>${busy.length ? busy.map((a) => `<button class="row" type="button" data-id="${esc(a.id)}" style="--c:${st(a)[1]}"><b>${esc(a.status === 'waiting' ? 'Attend ta réponse' : a.lastAction || st(a)[0])}</b><span>${esc(label(a))} · ${st(a)[0]}</span></button>`).join('') : '<p class="muted">Aucun agent ne travaille. Lance une session Claude Code, ou active le mode démo.</p>'}</div>`;
  }
  function extList() {
    const here = visitors.filter((v) => v.state !== 'out').length;
    return `<div class="card"><h3>Visiteurs externes <em>${here} sur place</em></h3>${extLog.length ? extLog.slice(0, 8).map((x) => `<div class="ext"><div>${esc(x.name)}<br><span>chez ${esc(x.who)}</span></div><span>${hhmmss(x.t)}</span></div>`).join('') : '<p class="muted">Les appels MCP, skills et web apparaîtront ici, et en personne à l\'accueil.</p>'}</div>`;
  }
  let lastSel;
  function hud(force) {
    $('#clk').textContent = tl.on && tl.frames[tl.i] ? 'Rejeu ' + hhmmss(tl.frames[tl.i].t).slice(0, 5) : hhmmss();
    setHTML($('#K'), kpis());
    if (force || lastSel !== sel || (sel && !$('#ddyn'))) { $('#dsel').innerHTML = detailHead(); lastSel = sel; }
    const dd = $('#ddyn'); if (dd) setHTML(dd, detailDyn());
    setHTML($('#live'), liveList());
    setHTML($('#ext'), extList());
    setHTML($('#rec'), recCard());
    const f = feed[0];
    setHTML($('#B'), `<div class="card tick"><b>Activité</b><p>${f ? hhmmss(f.t) + ' · ' + esc(f.text) : 'En attente des premières actions…'}</p><small>${[...state.agents.values()].filter((a) => a.status !== 'done').length} agents · ${visitors.filter((v) => v.state !== 'out').length} externes${state.demo ? ' · démo' : ''}</small></div>`);
  }
  $('#R').addEventListener('click', (ev) => {
    const f = ev.target.closest('[data-focus]');
    if (f) { try { window.webkit.messageHandlers.lotr.postMessage({ type: 'focusSession', agentId: f.dataset.focus }); } catch {} return; }
    const b = ev.target.closest('[data-id]'); if (b) { sel = b.dataset.id; hud(); }
  });
  $('#R').addEventListener('change', (ev) => {
    if (ev.target.id !== 'dept') return;
    const e = sel && ents.get(sel); if (!e) return;
    store.set('office.dept.' + e.a.project, ev.target.value);
    const team = [...ents.values()].filter((x) => x.a.sessionId === e.a.id);
    for (const x of team) release(x);
    for (const x of [e, ...team.filter((x) => x !== e)]) { x.tk = null; retarget(x, false); root.remove(x.m.g); x.m = person({ seed: hash(x.a.id), badge: new T.Color(DEPC[ev.target.value]).getHex() }); x.m.g.userData.ent = x; }
    log(e.a.project + ' déménage au service ' + DEPTS[ev.target.value]);
    hud(true);
  });

  /* ------------------------------------------------------------ sélection */
  const ray = new T.Raycaster(), mv = new T.Vector2(); let down = null;
  canvas.addEventListener('pointerdown', (ev) => { down = [ev.clientX, ev.clientY]; });
  let hovT = 0;
  canvas.addEventListener('pointermove', (ev) => {
    if (performance.now() - hovT < 80) return; hovT = performance.now();
    mv.set(ev.clientX / innerWidth * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mv, cam);
    const h = ray.intersectObjects([...[...ents.values()].filter((e) => e.m).map((e) => e.m.g), ...npcs.map((n) => n.m.g)], true)[0]; let o = h && h.object; while (o && !o.userData.ent && !o.userData.npc) o = o.parent;
    hov = o && o.userData.ent ? o.userData.ent.id : null; hovN = o && o.userData.npc ? o.userData.npc.id : null; canvas.style.cursor = hov ? 'pointer' : '';
  });
  canvas.addEventListener('pointerup', (ev) => {
    if (!down || Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > 5) return;
    mv.set(ev.clientX / innerWidth * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1); ray.setFromCamera(mv, cam);
    const objs = [...ents.values()].filter((e) => e.m).map((e) => e.m.g);
    const h = ray.intersectObjects(objs, true)[0]; let o = h && h.object; while (o && !o.userData.ent) o = o.parent;
    sel = o ? o.userData.ent.id : null; hud();
  });

  /* ------------------------------------------------------------ boucle */
  function resize() { ren.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();
  function step(o, dt, sp) {
    const p = o.path[0], dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
    if (d < .05) { o.x = p.x; o.z = p.z; o.path.shift(); if (!o.path.length && p.yaw !== undefined) o.yaw = p.yaw; return; }
    const m = Math.min(d, sp * dt); o.x += dx / d * m; o.z += dz / d * m;
    let dy = Math.atan2(dx, dz) - o.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); o.yaw += dy * Math.min(1, dt * 10);
  }
  // évitement entre personnes : celui qui marche s'écarte (sans jamais entrer dans un meuble)
  function avoid(dt) {
    const all = [...ents.values(), ...visitors, ...npcs].filter((o) => o.m && o.m.g.parent);
    for (const o of all) {
      if (!o.path || !o.path.length) continue;
      let px = 0, pz = 0;
      for (const q of all) {
        if (q === o) continue; const dx = o.x - q.x, dz = o.z - q.z, d = Math.hypot(dx, dz);
        if (d > .55 || d < 1e-4) continue;
        // à moins d'1 m du but, on laisse passer (sinon on n'arrive jamais à côté d'un collègue)
        const end = o.path[o.path.length - 1]; if (Math.hypot(end.x - o.x, end.z - o.z) < 1) continue;
        const k = (.55 - d) / .55, nx = dx / d, nz = dz / d, p = o.path[0], fx = p.x - o.x, fz = p.z - o.z, fl = Math.hypot(fx, fz) || 1;
        const side = (fx * nz - fz * nx) >= 0 ? 1 : -1; // on s'écarte sur le côté plutôt que de reculer
        px += (nx * .5 + (-fz / fl) * side * .8) * k; pz += (nz * .5 + (fx / fl) * side * .8) * k;
      }
      if (!px && !pz) continue;
      const mx = o.x + px * dt * 1.6, mz = o.z + pz * dt * 1.6;
      if (navFree(mx, mz)) { o.x = mx; o.z = mz; }
    }
  }
  const v3 = new T.Vector3(); let last = performance.now(), T0 = 0, hacc = 0, tacc = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (t - last) / 1000); last = t; T0 += dt;
    avoid(dt);
    for (const e of [...ents.values()]) {
      if (e.path.length) step(e, dt, 2.6);
      else if (e.tk === 'brief' && !e.briefArrived) { e.briefArrived = true; e.briefUntil = Date.now() + 3500; }
      else if (e.leaving) { dropEnt(e); continue; }
      if (!e.m) continue;
      const walking = e.path.length > 0;
      e.m.g.position.set(e.x, 0, e.z); e.m.g.rotation.y = e.yaw;
      const seated = !walking && ((e.tk === 'seat' && e.seat) || (e.spot && !e.spot.stand && ['apollo', 'hermes', 'cant'].includes(e.spot.room)));
      pose(e.m, walking ? 'walk' : seated ? (e.tk === 'seat' && ['coding', 'designing', 'running'].includes(e.a.status) ? 'type' : 'sit') : 'stand', T0 + (e.m.ph || (e.m.ph = Math.random() * 9)));
      const col = testsKo(e.a) ? (Math.sin(T0 * 8) > 0 ? '#f87171' : '#7f1d1d') : st(e.a)[1];
      if (testsKo(e.a)) { e.smk = (e.smk || 0) - dt; if (e.smk <= 0) { e.smk = .2; puff(e.x, 2.05, e.z); } }
      if (nightNow() && !['idle', 'done', 'waiting'].includes(e.a.status)) e.nightWork = true;
      e.m.bags.visible = !!e.nightWork;
      e.m.ring.material.color.set(sel === e.id ? '#ffffff' : col); e.m.ring.scale.setScalar(sel === e.id ? 1.35 : e.a.status === 'waiting' ? 1 + Math.sin(T0 * 6) * .12 : 1);
    }
    for (let i = visitors.length - 1; i >= 0; i--) {
      const v = visitors[i];
      if (v.path.length) step(v, dt, 3);
      else if (v.state === 'in') { v.state = 'visit'; if (v.host) v.yaw = Math.atan2(v.host.x - v.x, v.host.z - v.z); }
      else if (v.state === 'visit') { v.timer -= dt; if (v.timer <= 0 || !ents.has(v.host.id)) { v.path = nav(v.x, v.z, { x: -29, z: 0 }); v.state = 'out'; } }
      else if (v.state === 'out') { if (v.m) root.remove(v.m.g); if (v.lb) { v.lb.el.remove(); v.lb.dead = true; } visitors.splice(i, 1); continue; }
      if (v.m) { v.m.g.position.set(v.x, 0, v.z); v.m.g.rotation.y = v.yaw; pose(v.m, v.path.length ? 'walk' : 'stand', T0); }
    }
    for (const n of [...npcs]) {
      const mode = runNpc(n, dt); if (!n.m.g.parent) continue;
      n.m.g.position.set(n.x, 0, n.z); n.m.g.rotation.y = n.yaw;
      pose(n.m, mode === 'walk' ? 'walk' : n.act === 'mop' ? 'mop' : 'stand', T0 + (n.ph || (n.ph = Math.random() * 9)));
    }
    stepParts(dt);
    const alarmOn = alarmUntil > Date.now(), flash = alarmOn && Math.sin(T0 * 14) > 0;
    alarmL.intensity = flash ? 3.5 : 0; beaconM.emissiveIntensity = alarmOn ? (flash ? 3 : .3) : 0; document.body.classList.toggle('alarm', alarmOn);
    if (tl.on && tl.play) { tl.acc += dt * tl.speed; while (tl.acc >= 1.2 && tl.play) { tl.acc -= 1.2; if (tl.i >= tl.frames.length - 1) { tl.play = false; tlUI(); } else { tl.i++; tlStep(); } } }
    if (bossM) { pose(bossM, 'type', T0); } if (bossM) bossM.ring.material.color.set([...state.agents.values()].some((a) => a.status === 'waiting') ? (Math.sin(T0 * 6) > 0 ? '#fbbf24' : '#7c5a0a') : '#f5c542');
    hacc += dt; if (hacc > .5) { hacc = 0; hud(); stepProps(); for (const e of ents.values()) if (!e.leaving) retarget(e, false); }
    tacc += dt; if (tacc > 2) { tacc = 0; tvs.forEach(drawTV); blink.forEach((b) => { b.visible = Math.random() > .3; }); }
    ctl.update(); ren.render(scene, cam);
    const W = innerWidth, H = innerHeight;
    for (const o of L) {
      if (o.dead) continue;
      if (o.obj) v3.set(o.obj.x, o.obj.m ? o.obj.m.top + .1 : 2, o.obj.z); else v3.copy(o.p);
      v3.project(cam);
      if (v3.z > 1) { o.el.style.display = 'none'; continue; }
      o.el.style.display = '';
      o.el.style.transform = `translate(${((v3.x + 1) / 2 * W).toFixed(1)}px,${((1 - v3.y) / 2 * H).toFixed(1)}px) translate(-50%,-100%)`;
      const h = o.fn(); if (h !== o.last) { o.el.innerHTML = h; o.last = h; }
      o.el.classList.toggle('sel', !!o.obj && o.obj.id === sel);
    }
    L = L.filter((o) => !o.dead);
  }
  // aide au débogage visuel : ?debug expose la caméra et les événements festifs
  if (/[?&]debug\b/.test(location.search)) window.officeDebug = { cam, ctl, ents, npcs, visitors, navFree, party: (id) => party(ents.get(id) || [...ents.values()][0]), alarm: () => fireAlarm([...ents.values()][0], 'rm -rf dist'), select: (id) => { sel = id; hud(true); }, tlOpen };
  $('#load').remove();
  hud(true);
  connect();
  requestAnimationFrame(frame);
})();
