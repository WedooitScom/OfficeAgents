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
  F.push({ t: 'desk', x: -16.8, z: 4.1, yaw: Math.PI, w: 2.4 }, { t: 'rug', x: -16, z: 9.5, w: 5, d: 5 }, { t: 'sofa', x: -19.2, z: 9.3, yaw: Math.PI / 2, w: 2.8 }, { t: 'sofa', x: -12.8, z: 9.3, yaw: -Math.PI / 2, w: 2.8 }, { t: 'table', x: -16, z: 9.3, w: 1, d: 1.6, h: .4 }, { t: 'plant', x: -19.2, z: 13.2, s: 1.2 }, { t: 'plant', x: -12.8, z: 13.2, s: 1.2 }, { t: 'plant', x: -19.2, z: 2, s: .9 });
  for (const [x, z, y] of [[-18.5, 8.6, Math.PI / 2], [-18.5, 10, Math.PI / 2], [-13.5, 8.6, -Math.PI / 2], [-13.5, 10, -Math.PI / 2]]) spot(x, z, y, 'lobby', null);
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
  F.push({ t: 'plant', x: 19.4, z: 2, s: .9 });

  /* ------------------------------------------------------------ état */
  const state = { agents: new Map(), usage: { real: null, demo: null }, demo: false };
  const ents = new Map(); // id -> entité animée
  const visitors = [];
  const feed = [];
  const extLog = [];
  let sel = null, hov = null;
  const STATUS = {
    thinking: ['Réfléchit', '#a78bfa'], coding: ['Code', '#34d399'], designing: ['Design', '#f472b6'], running: ['Exécute', '#60a5fa'],
    talking: ['Délègue', '#22d3ee'], waiting: ['Attend ta réponse', '#fbbf24'], idle: ['En pause', '#fb923c'], done: ['Terminé', '#94a3b8'],
  };
  const st = (a) => STATUS[a.status] || ['…', '#94a3b8'];
  const isSession = (a) => a.kind === 'session';
  const label = (a) => (isSession(a) ? a.project : a.subagentType || 'sous-agent');
  const testsKo = (a) => { const s = isSession(a) ? a : state.agents.get(a.sessionId); return !!(s && s.tests && s.tests.rainUntil && s.tests.rainUntil > Date.now()); };
  function log(text) { feed.unshift({ t: Date.now(), text }); if (feed.length > 60) feed.pop(); }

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
  function freeSpot(room, e) { const f = RM[room].spots.filter((s) => !s.by); if (!f.length) return null; const s = f[hash(e.id) % f.length]; s.by = e.id; return s; }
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
  const roomAt = (x, z) => ROOMS.find((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);

  function desired(e) {
    const a = e.a;
    const now = Date.now();
    if (e.meetUntil > now && a.status !== 'waiting' && !(isSession(a) && a.status === 'done')) return e.meetRoom || 'apollo';
    if (e.briefUntil > now && ents.get(e.briefOf)?.seat) return 'brief';
    if (a.status === 'done') return 'leave';
    if (a.status === 'waiting') return 'dir';
    if (a.status === 'idle' && isSession(a) && now - (e.idleAt || 0) > 15000) return hash(a.id + Math.floor((e.idleAt || 0) / 1000)) % 4 === 0 ? 'wc' : 'cant';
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
    if (k === 'leave') { e.leaving = true; e.path = route(from, null, { x: -29, z: 0 }); e.path.push({ x: -29, z: 0 }); return; }
    if (k === 'brief') {
      const b = ents.get(e.briefOf).seat, c = Math.cos(b.yaw), sn = Math.sin(b.yaw);
      p = { x: b.x + c * .9, z: b.z - sn * .9, yaw: b.yaw - Math.PI / 2 }; room = b.room;
    } else if (k === 'seat') { if (!e.seat) e.seat = seatFor(e); p = e.seat; room = e.seat ? e.seat.room : 'cant'; }
    else { e.spot = freeSpot(k, e); p = e.spot; room = k; }
    if (!p) { p = e.seat || { x: RM.cant.cx, z: RM.cant.cz }; room = roomAt(p.x, p.z)?.k; }
    if (quiet) { e.x = p.x; e.z = p.z; e.yaw = p.yaw || 0; e.path = []; return; }
    e.path = route(from, room, p);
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
    if (e) retarget(e, false);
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
    const name = visitorName(en);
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
    v.path = route(null, r ? r.k : null, p).filter((q, i) => i > 0 || true);
    v.path.unshift({ x: -20, z: 0 });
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
  function connect() {
    if (window.OFFICE_REPLAY) return replay(window.OFFICE_REPLAY);
    const es = new EventSource('stream');
    for (const name in handlers) es.addEventListener(name, (m) => { try { handlers[name](JSON.parse(m.data)); } catch (err) { console.error('[office]', name, err); } });
    es.onopen = () => setConn(true);
    es.onerror = () => setConn(false);
  }
  function replay(rec) {
    setConn(true, 'Rejeu de démo');
    $('#sub').textContent = 'Rejeu enregistré du mode démo';
    let i = 0, t0 = performance.now();
    const step = () => {
      const now = performance.now() - t0;
      while (i < rec.length && rec[i].dt <= now) { const r = rec[i++]; try { handlers[r.type] && handlers[r.type](r.data); } catch (err) { console.error(err); } }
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
      case 'tv': { const g = grp(it.x, it.z, it.yaw); box(it.w + .1, it.w * .5 + .1, .08, 0x111111, 0, 1.1, 0, g); const sc = new T.Mesh(new T.PlaneGeometry(it.w, it.w * .5), new T.MeshBasicMaterial({ map: tvTex(it.k) })); sc.position.set(0, 1.15 + it.w * .25, .045); g.add(sc); break; }
    }
  }
  function wall(x0, z0, x1, z1, h, kind) {
    const hz = z0 === z1, len = hz ? x1 - x0 : z1 - z0; if (len <= .01) return;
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
    scene.add(new T.HemisphereLight(0x9fbfff, 0x1a1208, .55));
    const d = new T.DirectionalLight(0xffe0b8, 1.05); d.position.set(-18, 30, 14); d.castShadow = true; d.shadow.mapSize.set(2048, 2048);
    Object.assign(d.shadow.camera, { left: -30, right: 30, top: 24, bottom: -24, near: 1, far: 90 }); d.shadow.bias = -.0005; d.shadow.normalBias = .02; scene.add(d);
    for (const [x, z, c, i] of [[-15, -7, 0xffc98a, .9], [1, -7, 0xffc98a, .7], [-3, 7, 0x9fd3ff, .8], [16, 7, 0xffc98a, .9], [-16, 8, 0xffd9a8, .7], [9, -7, 0xffc98a, .6]]) { const p = new T.PointLight(c, i, 14, 2); p.position.set(x, 3.2, z); scene.add(p); }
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
    const hairC = P(HAIRC, 10), top = o.top ?? P(TOPS[style], 13), pants = P(PANTS, 16), shoe = (h >> 19) % 3 ? 0x1a1a1a : 0xeeeeee;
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
    // accessoire des visiteurs
    if (o.ext) { box(.3, .22, .08, 0x3b2a1a, .3, .55, 0, body); box(.12, .1, .015, o.ext, -.07, 1.2, .118, body, { emissive: o.ext, emissiveIntensity: .5 }); }
    const ring = new T.Mesh(new T.RingGeometry(.36, .48, 32), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .03; g.add(ring);
    return { g, body, legs, arms, head, ring, top: 2.0 };
  }
  // Poses : debout, marche, assis, assis qui tape au clavier
  function pose(m, mode, t) {
    const [L, R] = m.legs, [AL, AR] = m.arms;
    let hl = 0, hr = 0, kl = 0, kr = 0, sl = 0, sr = 0, el = 0, er = 0, by = 0, bz = 0, hy = 0;
    if (mode === 'walk') { const s = Math.sin(t * 9); hl = s * .5; hr = -s * .5; kl = Math.max(0, -s) * .7; kr = Math.max(0, s) * .7; sl = -s * .4; sr = s * .4; el = er = -.25; by = Math.abs(Math.cos(t * 9)) * .03; }
    else if (mode === 'sit' || mode === 'type') { hl = hr = -Math.PI / 2; kl = kr = Math.PI / 2; by = -.42; bz = -.05;
      if (mode === 'type') { sl = sr = -.45; el = -1.05 + Math.sin(t * 14) * .08; er = -1.05 + Math.cos(t * 13) * .08; hy = -.12; } else { sl = sr = -.15; el = er = -.9; } }
    else { sl = sr = .05; el = er = -.08; }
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

  /* ------------------------------------------------------------ HUD */
  function setHTML(el, h) { if (el._h !== h) { el.innerHTML = h; el._h = h; } }
  function kpis() {
    const all = [...state.agents.values()], ss = all.filter((a) => isSession(a) && a.status !== 'done'), subs = all.filter((a) => !isSession(a) && a.status !== 'done');
    const w = all.filter((a) => a.status === 'waiting').length, u = usage();
    const g = (p) => (p == null ? '' : `<div class="g"><i class="${p >= 80 ? 'hot' : ''}" style="width:${Math.min(100, p).toFixed(0)}%"></i></div>`);
    const five = u && u.five ? u.five.pct : null, seven = u && u.seven ? u.seven.pct : null;
    const items = [
      ['Sessions actives', ss.length], ['Sous-agents', subs.length], ['T\'attendent', w, w ? 'warn' : ''],
      ['Jetons aujourd\'hui', fmtTok(u && u.today && u.today.tokens ? u.today.tokens.total : null)], ['Coût du jour', u && u.today && u.today.costUsd != null ? u.today.costUsd.toFixed(2).replace('.', ',') + ' $' : '—'],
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
  function detailDyn() {
    const e = sel && ents.get(sel); if (!e) return '';
    const a = e.a, s = st(a), tok = a.tokens, room = roomAt(e.x, e.z);
    const mission = isSession(a) ? a.lastPrompt : a.description || a.prompt;
    return `<span class="pill" style="--c:${s[1]}"><i></i>${s[0]}</span>${testsKo(a) ? ' <span class="pill" style="--c:#f87171"><i></i>Tests en échec</span>' : ''}
      ${a.waiting ? `<p class="wait">${esc(trunc(a.waiting.message, 220))}</p>` : ''}
      ${mission ? `<p class="lbl">Mission</p><p class="txt">${esc(trunc(mission, 160))}</p>` : ''}
      <p class="lbl">Dernière action</p><p class="txt">${esc(a.lastAction || '—')}</p>
      <div class="stats"><div><b>${fmtTok(tok ? tok.total : null)}</b><span>jetons</span></div><div><b>${esc(tok && tok.model ? tok.model.replace(/^claude-/, '') : '—')}</b><span>modèle</span></div><div><b>${esc(room ? room.n : 'Couloir')}</b><span>pièce</span></div></div>
      ${isSession(a) ? `<p class="muted">${(a.subagents || []).length} sous-agent(s) · ${a.toolCount || 0} outils utilisés${a.cwd ? ' · ' + esc(trunc(a.cwd.split('/').slice(-2).join('/'), 30)) : ''}</p>` : ''}
      ${(a.actions || []).length ? `<p class="lbl">Historique</p><ul class="acts">${a.actions.slice(0, 6).map((x) => `<li>${hhmmss(x.t)} · ${esc(x.text)}</li>`).join('')}</ul>` : ''}`;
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
    $('#clk').textContent = hhmmss();
    setHTML($('#K'), kpis());
    if (force || lastSel !== sel || (sel && !$('#ddyn'))) { $('#dsel').innerHTML = detailHead(); lastSel = sel; }
    const dd = $('#ddyn'); if (dd) setHTML(dd, detailDyn());
    setHTML($('#live'), liveList());
    setHTML($('#ext'), extList());
    const f = feed[0];
    setHTML($('#B'), `<div class="card tick"><b>Activité</b><p>${f ? hhmmss(f.t) + ' · ' + esc(f.text) : 'En attente des premières actions…'}</p><small>${[...state.agents.values()].filter((a) => a.status !== 'done').length} agents · ${visitors.filter((v) => v.state !== 'out').length} externes${state.demo ? ' · démo' : ''}</small></div>`);
  }
  $('#R').addEventListener('click', (ev) => { const b = ev.target.closest('[data-id]'); if (b) { sel = b.dataset.id; hud(); } });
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
    const h = ray.intersectObjects([...ents.values()].filter((e) => e.m).map((e) => e.m.g), true)[0]; let o = h && h.object; while (o && !o.userData.ent) o = o.parent;
    hov = o ? o.userData.ent.id : null; canvas.style.cursor = hov ? 'pointer' : '';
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
  const v3 = new T.Vector3(); let last = performance.now(), T0 = 0, hacc = 0, tacc = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (t - last) / 1000); last = t; T0 += dt;
    for (const e of [...ents.values()]) {
      if (e.path.length) step(e, dt, 2.6);
      else if (e.tk === 'brief' && !e.briefArrived) { e.briefArrived = true; e.briefUntil = Date.now() + 3500; }
      else if (e.leaving) { dropEnt(e); continue; }
      if (!e.m) continue;
      const walking = e.path.length > 0;
      e.m.g.position.set(e.x, 0, e.z); e.m.g.rotation.y = e.yaw;
      const seated = !walking && ((e.tk === 'seat' && e.seat) || (e.spot && ['apollo', 'hermes', 'cant'].includes(e.spot.room)));
      pose(e.m, walking ? 'walk' : seated ? (e.tk === 'seat' && ['coding', 'designing', 'running'].includes(e.a.status) ? 'type' : 'sit') : 'stand', T0 + (e.m.ph || (e.m.ph = Math.random() * 9)));
      const col = testsKo(e.a) ? (Math.sin(T0 * 8) > 0 ? '#f87171' : '#7f1d1d') : st(e.a)[1];
      e.m.ring.material.color.set(sel === e.id ? '#ffffff' : col); e.m.ring.scale.setScalar(sel === e.id ? 1.35 : e.a.status === 'waiting' ? 1 + Math.sin(T0 * 6) * .12 : 1);
    }
    for (let i = visitors.length - 1; i >= 0; i--) {
      const v = visitors[i];
      if (v.path.length) step(v, dt, 3);
      else if (v.state === 'in') { v.state = 'visit'; if (v.host) v.yaw = Math.atan2(v.host.x - v.x, v.host.z - v.z); }
      else if (v.state === 'visit') { v.timer -= dt; if (v.timer <= 0 || !ents.has(v.host.id)) { const r = roomAt(v.x, v.z); v.path = route(r ? r.k : null, null, { x: -20, z: 0 }); v.path.push({ x: -29, z: 0 }); v.state = 'out'; } }
      else if (v.state === 'out') { if (v.m) root.remove(v.m.g); if (v.lb) { v.lb.el.remove(); v.lb.dead = true; } visitors.splice(i, 1); continue; }
      if (v.m) { v.m.g.position.set(v.x, 0, v.z); v.m.g.rotation.y = v.yaw; pose(v.m, v.path.length ? 'walk' : 'stand', T0); }
    }
    if (bossM) { pose(bossM, 'type', T0); } if (bossM) bossM.ring.material.color.set([...state.agents.values()].some((a) => a.status === 'waiting') ? (Math.sin(T0 * 6) > 0 ? '#fbbf24' : '#7c5a0a') : '#f5c542');
    hacc += dt; if (hacc > .5) { hacc = 0; hud(); for (const e of ents.values()) if (!e.leaving) retarget(e, false); }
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
  $('#load').remove();
  hud(true);
  connect();
  requestAnimationFrame(frame);
})();
