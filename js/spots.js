// Places that may be hard to get through (stairs, no footpath, unpaved path...),
// worked out from OpenStreetMap data, in two steps:
// 1. Straight away from the map itself (stairs, unpaved paths, streets with no footpath drawn).
// 2. Then from the public Overpass service, which also knows about "sidewalk=no", slopes, gates and
//    wheelchair tags. One roughly 1 km square at a time, kept until the app is closed. If it's
//    down or busy, step 1 stays.
const Spots = (() => {
  const CELL = 0.01, PAD = 0.0003, NEAR_PATH = 18, STEP = 15, MIN_RUN = 45;   // degrees, degrees, metres, metres, metres
  const STREETS = ['residential', 'unclassified', 'tertiary', 'secondary', 'primary'];
  const PATHS = ['footway', 'path', 'pedestrian', 'cycleway', 'steps'];
  const UNPAVED = ['unpaved', 'gravel', 'fine_gravel', 'dirt', 'earth', 'ground', 'grass', 'sand', 'mud', 'woodchips', 'pebblestone', 'rock'];
  // Every spot is an automatic alert. sure: false = our best guess, because the map data doesn't say.
  // why: shown to everyone, so it has to make sense on foot, on a bike and in a wheelchair.
  // alert: who gets told. avoid: who is never sent this way (as far as we know about it).
  const KINDS = {
    steps:   { title: 'Stairs', icon: 'stepsOnly', sure: true, why: 'Stairs here, with no ramp recorded.', alert: ALL, avoid: ['wheelchair', 'bike'] },
    nopath:  { title: 'No footpath', icon: 'noFootpath', sure: true, why: 'This street has no footpath. Watch for cars.', alert: ALL, avoid: [] },
    maybe:   { title: 'Maybe no footpath', icon: 'noFootpath', sure: false, why: 'There may be no footpath along here. Watch for cars.', alert: ALL, avoid: [] },
    nowheel: { title: 'Limited access', icon: 'wheelchair', sure: true, why: 'Not everyone can get through here.', alert: ['wheelchair'], avoid: ['wheelchair'] },
    unpaved: { title: 'Unpaved path', icon: 'surface', sure: true, why: 'Loose, soft or bumpy ground. Take it slowly.', alert: ALL, avoid: ['wheelchair'] },
    steep:   { title: 'Steep path', icon: 'surface', sure: true, why: 'Steep slope. Take it slowly.', alert: ALL, avoid: ['wheelchair'] },
    barrier: { title: 'Narrow gate', icon: 'blocked', sure: true, why: 'Gate or barrier that may be a tight fit.', alert: ALL, avoid: ['wheelchair', 'bike'] },
  };

  function pathKind(t) {
    if (t.highway === 'steps') return t['ramp:wheelchair'] === 'yes' || t.wheelchair === 'yes' || (t.conveying && t.conveying !== 'no') ? null : 'steps';
    if (t.wheelchair === 'no') return 'nowheel';
    if (Math.abs(parseFloat(t.incline)) > 8.3 && /%/.test(t.incline)) return 'steep';
    return UNPAVED.includes(t.surface) ? 'unpaved' : null;
  }
  // 'yes', 'no', or null when nobody has recorded it. A footpath on one side is enough.
  function sidewalk(t) {
    const v = ['sidewalk', 'sidewalk:both', 'sidewalk:left', 'sidewalk:right'].map(k => t[k]).filter(Boolean);
    if (!v.length) return null;
    if (v.some(x => x !== 'no' && x !== 'none')) return 'yes';
    // Only one side recorded as "no" says nothing about the other side.
    return t.sidewalk || t['sidewalk:both'] || (t['sidewalk:left'] && t['sidewalk:right']) ? 'no' : null;
  }
  // Points every STEP metres along a line.
  function sample(line) {
    const out = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Geo.metres(a, b) / STEP));
      for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    return out;
  }
  // Raw map data -> list of { kind, line } (or { kind, point }), kept to the box [s, w, n, e].
  function classify(elements, box) {
    const inside = p => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3];
    const ways = elements.filter(e => e.type === 'way' && e.geometry && e.tags).map(e => ({ t: e.tags, line: e.geometry.filter(Boolean).map(g => [g.lat, g.lon]) })).filter(w => w.line.length > 1);
    const out = [];
    const runs = (line, kind, keep, min) => {   // stretches of the line where keep(point) is true
      let run = [];
      const flush = () => { if (run.length > 1 && run.reduce((s, p, i) => s + (i ? Geo.metres(run[i - 1], p) : 0), 0) >= min) out.push({ kind, line: run }); run = []; };
      for (const p of line) if (inside(p) && keep(p)) run.push(p); else flush();
      flush();
    };
    // Footpaths go in a grid, so "is there one near this bit of street?" is quick.
    const grid = new Map(), G = 0.0003, key = (y, x) => y + ',' + x;
    for (const w of ways) if (PATHS.includes(w.t.highway)) for (const p of sample(w.line)) {
      const k = key(Math.floor(p[0] / G), Math.floor(p[1] / G)); grid.has(k) ? grid.get(k).push(p) : grid.set(k, [p]);
    }
    const nearPath = p => {
      const y = Math.floor(p[0] / G), x = Math.floor(p[1] / G);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(key(y + i, x + j)) || []) if (Geo.metres(p, q) <= NEAR_PATH) return true;
      return false;
    };
    for (const w of ways) {
      const pts = sample(w.line);
      if (PATHS.includes(w.t.highway)) { const k = pathKind(w.t); if (k) runs(pts, k, () => true, 0); }
      else {
        const s = sidewalk(w.t);
        if (s === 'no') runs(pts, 'nopath', () => true, 0);
        else if (s === null) runs(pts, 'maybe', p => !nearPath(p), MIN_RUN);
      }
    }
    for (const e of elements) if (e.type === 'node' && inside([e.lat, e.lon])) out.push({ kind: 'barrier', point: [e.lat, e.lon] });
    return out;
  }

  const query = b => { const box = b.map(x => x.toFixed(4)).join(','); return `[out:json][timeout:20][bbox:${box}];(way[highway~"^(${STREETS.concat(PATHS).join('|')})$"];node[barrier~"^(stile|turnstile|kissing_gate|cycle_barrier|full-height_turnstile)$"];);out geom;`; };
  async function fetchBox(b) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query(b) }), signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      if (d.remark && /error|timed out/i.test(d.remark)) throw new Error(d.remark);   // half an answer
      return d.elements;
    } finally { clearTimeout(timer); }
  }

  // Loads whatever is missing around the view [s, w, n, e]. Returns true if there was something new.
  const cells = new Map();   // "y,x" -> spots
  let busy = false;
  async function load(view) {
    if (busy) return false;
    const y0 = Math.floor(view[0] / CELL), y1 = Math.floor(view[2] / CELL), x0 = Math.floor(view[1] / CELL), x1 = Math.floor(view[3] / CELL);
    const missing = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!cells.has(y + ',' + x)) missing.push([y, x]);
    if (!missing.length || missing.length > 16) return false;
    const ys = missing.map(m => m[0]), xs = missing.map(m => m[1]);
    const box = [Math.min(...ys) * CELL, Math.min(...xs) * CELL, (Math.max(...ys) + 1) * CELL, (Math.max(...xs) + 1) * CELL];
    busy = true;
    try {
      const elements = await fetchBox([box[0] - PAD, box[1] - PAD, box[2] + PAD, box[3] + PAD]);
      for (const [y, x] of missing) cells.set(y + ',' + x, classify(elements, [y * CELL, x * CELL, (y + 1) * CELL, (x + 1) * CELL]));
      return true;
    } finally { busy = false; }
  }
  // Step 1: roads and paths from the map tiles, turned into the same shape as step 2's data.
  const rough = { me: [], view: [] };   // around you, and around wherever the map is looking
  const TILE_CLASS = { minor: 'residential', tertiary: 'tertiary', secondary: 'secondary', primary: 'primary' };
  function fromTiles(features, box, slot) {
    const elements = [];
    for (const f of features) {
      const p = f.properties, highway = p.class === 'path' || p.class === 'pedestrian' ? (PATHS.includes(p.subclass) ? p.subclass : 'path') : TILE_CLASS[p.class];
      if (!highway || p.subclass === 'corridor' || p.subclass === 'platform' || p.ramp || p.brunnel === 'tunnel' || !/LineString/.test(f.geometry.type)) continue;
      for (const l of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates)
        elements.push({ type: 'way', tags: { highway, surface: p.surface }, geometry: l.map(c => ({ lat: c[1], lon: c[0] })) });
    }
    rough[slot] = classify(elements, box);
  }
  const key = s => { const p = s.point || s.line[s.line.length >> 1]; return s.kind + p[0].toFixed(5) + ',' + p[1].toFixed(5); };
  const cellOf = s => { const p = s.point || s.line[s.line.length >> 1]; return Math.floor(p[0] / CELL) + ',' + Math.floor(p[1] / CELL); };
  // Everything we know about. cleared: [{ kind, lat, lng }] an admin has said isn't a problem.
  function list(cleared = []) {
    const unique = new Map();   // the two rough areas usually overlap
    for (const s of [...rough.me, ...rough.view]) if (!cells.has(cellOf(s))) unique.set(key(s), s);
    const all = [...[...cells.values()].flat(), ...unique.values()];
    return !cleared.length ? all : all.filter(s => !cleared.some(c => c.kind === s.kind && Geo.metres([c.lat, c.lng], s.point || Geo.snap([s.line], [c.lat, c.lng])) < 6));
  }
  function geojson(spots) {
    const features = [];
    for (const s of spots) features.push({ type: 'Feature', properties: { kind: s.kind, sure: KINDS[s.kind].sure },
      geometry: s.point ? { type: 'Point', coordinates: Geo.ll(s.point) } : { type: 'LineString', coordinates: s.line.map(Geo.ll) } });
    return { type: 'FeatureCollection', features };
  }
  return { KINDS, load, fromTiles, list, key, geojson, classify };
})();
