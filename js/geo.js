// Distance maths, address search and routing.
// Points are [lat, lng] everywhere in this app. (MapLibre wants [lng, lat]: use ll().)
const Geo = (() => {
  const rad = Math.PI / 180;
  const ll = p => [p[1], p[0]];

  function metres(a, b) {
    const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    const y = Math.sin((b[1] - a[1]) * rad) * Math.cos(b[0] * rad);
    const x = Math.cos(a[0] * rad) * Math.sin(b[0] * rad) - Math.sin(a[0] * rad) * Math.cos(b[0] * rad) * Math.cos((b[1] - a[1]) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }
  const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

  // The point m metres from p in direction deg.
  const ahead = (p, deg, m) => [p[0] + (m * Math.cos(deg * rad)) / 111195, p[1] + (m * Math.sin(deg * rad)) / (111195 * Math.cos(p[0] * rad))];

  // Circle polygon (for zones), as GeoJSON [lng, lat] ring.
  function circle(c, r, n = 48) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * 2 * Math.PI;
      out.push([c[1] + (r * Math.sin(t)) / (111320 * Math.cos(c[0] * rad)), c[0] + (r * Math.cos(t)) / 110540]);
    }
    return out;
  }

  // Google/Valhalla encoded polyline -> [[lat, lng]]
  function decode(str, precision = 6) {
    const f = 10 ** precision, pts = [];
    let i = 0, lat = 0, lng = 0;
    while (i < str.length) {
      for (const k of [0, 1]) {
        let shift = 0, result = 0, b;
        do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
        const d = result & 1 ? ~(result >> 1) : result >> 1;
        if (k === 0) lat += d; else lng += d;
      }
      pts.push([lat / f, lng / f]);
    }
    return pts;
  }

  // Adds cumulative distances to a route so we can tell how far along it you are.
  function prepare(plan) {
    const cum = [0];
    for (let i = 1; i < plan.line.length; i++) cum.push(cum[i - 1] + metres(plan.line[i - 1], plan.line[i]));
    plan.cum = cum; plan.total = cum[cum.length - 1];
    plan.steps.forEach(s => (s.along = cum[Math.min(s.idx, cum.length - 1)]));
    return plan;
  }

  // Closest point on the route to p. Returns segment index, distance off the route, and metres along it.
  function nearest(plan, p, from = 0) {
    const L = plan.line, kx = 111320 * Math.cos(p[0] * rad), ky = 110540;
    let best = { i: 0, dist: Infinity, along: 0 };
    for (let i = Math.max(0, from); i < L.length - 1; i++) {
      const ax = (L[i][1] - p[1]) * kx, ay = (L[i][0] - p[0]) * ky;
      const bx = (L[i + 1][1] - p[1]) * kx, by = (L[i + 1][0] - p[0]) * ky;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best.dist) best = { i, dist: d, along: plan.cum[i] + t * Math.sqrt(len2) };
    }
    return best;
  }

  // Closest point to p on any of these lines.
  function snap(lines, p) {
    let best = p, bd = Infinity;
    const kx = Math.cos(p[0] * rad);
    for (const L of lines) for (let i = 0; i < L.length - 1; i++) {
      const a = L[i], dy = L[i + 1][0] - a[0], dx = (L[i + 1][1] - a[1]) * kx, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dy + (p[1] - a[1]) * kx * dx) / len2)) : 0;
      const q = [a[0] + t * (L[i + 1][0] - a[0]), a[1] + t * (L[i + 1][1] - a[1])], d = metres(p, q);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  async function getJSON(url, ms = 10000, options = {}) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { ...options, signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }

  // ---------- Address search ----------
  // Photon: made for search-as-you-type. Nominatim: used when you press search.
  const NEARBY = 0.5;   // degrees each way, about 50 km
  const boxAround = p => [p[1] - NEARBY, p[0] - NEARBY, p[1] + NEARBY, p[0] + NEARBY].map(x => x.toFixed(3)).join(',');
  const PLACES = ['city', 'town', 'suburb', 'village', 'state'];
  async function photon(q, near, box = '112,-44,154,-10') {
    const u = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${near[0]}&lon=${near[1]}&zoom=12&location_bias_scale=0.1&limit=10&lang=en&bbox=${box}`;
    const d = await getJSON(u, 5000);
    return d.features.map(f => {
      const p = f.properties, street = p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street;
      const name = p.name || street || p.city || 'Place';
      const detail = [p.name && street, p.district || p.locality, p.city, p.state].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(', ');
      return { name, detail, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], town: p.osm_key === 'place' && PLACES.includes(p.osm_value) };
    });
  }
  async function nominatim(q, near, bounded) {
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=au&limit=10&viewbox=${boxAround(near)}${bounded ? '&bounded=1' : ''}&q=${encodeURIComponent(q)}`;
    const d = await getJSON(u, 8000);
    return d.map(r => {
      const parts = r.display_name.split(', ');
      return { name: r.name || parts[0], detail: parts.slice(1, 4).join(', '), lat: +r.lat, lng: +r.lon, town: PLACES.includes(r.addresstype) };
    });
  }

  // "Office works" and "Officeworks" are the same thing to a person.
  const words = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const named = (q, r) => words(r.name).join('').includes(words(q).join(''));   // just as typed, spaces aside
  function matches(q, r) {
    const want = words(q), have = words(r.name + ' ' + r.detail);
    return named(q, r) || want.every(w => have.some(h => h.startsWith(w)));
  }
  // Best first: a town you typed the whole name of, then names just as you typed them, then the same words
  // anywhere ("smith street camden"), each nearest first. Loose matches (spelling mistakes) only if there's nothing better.
  function rank(q, list, near) {
    const typed = words(q).join(''), tier = r => r.town && words(r.name).join('') === typed ? 0 : named(q, r) ? 1 : matches(q, r) ? 2 : 3;
    const out = [];
    for (const r of list.map(r => ({ ...r, away: metres(near, [r.lat, r.lng]), tier: tier(r) })).sort((a, b) => a.tier - b.tier || a.away - b.away)) {
      if (!out.some(x => x.name === r.name && metres([x.lat, x.lng], [r.lat, r.lng]) < 80)) out.push(r);
    }
    // Found it around here? Then the ones in other states are just clutter. Same for loose matches.
    const good = out.filter(r => r.tier < 3), close = good.some(r => r.tier > 0 && r.away < 50000);
    return (close ? good.filter(r => r.tier === 0 || r.away < 200000) : good.length ? good : out).slice(0, 6).map(({ name, detail, lat, lng, away }) => ({ name, detail, lat, lng, away }));
  }
  // Looks around you first and in the rest of the country at the same time. pressed: search was pressed,
  // so also try the slower, more thorough search.
  async function search(q, near, pressed) {
    const box = boxAround(near), joined = words(q).join(''), split = words(q).length > 1 && !/\d/.test(q);
    const quiet = p => p.catch(() => []);
    const [local, wide] = await Promise.all([quiet(photon(q, near, box)), quiet(photon(q, near))]);
    const all = [...local, ...wide];
    const found = (test = matches) => all.some(r => test(q, r) && metres(near, [r.lat, r.lng]) < 50000);
    if (!found(named) && split) all.push(...await quiet(photon(joined, near, box)));
    if (pressed && !found()) all.push(...await quiet(nominatim(q, near, true)));
    if (pressed && !found(named) && split) { await wait(1100); all.push(...await quiet(nominatim(joined, near, true))); }   // it allows one search a second
    if (pressed && !wide.length) { await wait(1100); all.push(...await quiet(nominatim(q, near))); }   // the rest of the country, if the first service is down
    return rank(q, all, near);
  }
  const wait = t => new Promise(r => setTimeout(r, t));

  // ---------- Routing ----------
  // Turn direction names, drawn by ICON.turn().
  const VALHALLA_ARROWS = { 4: 'arrive', 5: 'arrive', 6: 'arrive', 9: 'slight-right', 10: 'right', 11: 'sharp-right', 12: 'uturn', 13: 'uturn',
    14: 'sharp-left', 15: 'left', 16: 'slight-left', 18: 'slight-right', 19: 'slight-left', 20: 'slight-right', 21: 'slight-left', 23: 'slight-right',
    24: 'slight-left', 26: 'roundabout', 27: 'roundabout', 39: 'lift', 40: 'stairs', 41: 'lift' };

  async function valhalla(body) {
    const d = await getJSON('https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(body)), 15000);
    const leg = d.trip.legs[0];
    return {
      shape: leg.shape, line: decode(leg.shape, 6), km: d.trip.summary.length, sec: d.trip.summary.time,
      steps: leg.maneuvers.map(m => ({
        idx: m.begin_shape_index, text: m.instruction, arrow: VALHALLA_ARROWS[m.type] || 'straight',
        say: m.verbal_pre_transition_instruction || m.instruction,
      })),
    };
  }

  // Backup router (no wheelchair profile, no avoiding alerts).
  const OSRM_ARROWS = { 'uturn': 'uturn', 'sharp right': 'sharp-right', 'right': 'right', 'slight right': 'slight-right', 'straight': 'straight', 'slight left': 'slight-left', 'left': 'left', 'sharp left': 'sharp-left' };
  async function osrm(from, to, mode) {
    const u = `https://routing.openstreetmap.de/routed-${mode === 'bike' ? 'bike' : 'foot'}/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=polyline6&steps=true`;
    const d = await getJSON(u, 15000), r = d.routes[0], line = decode(r.geometry, 6);
    let j = 0;
    const steps = r.legs[0].steps.map(s => {
      const m = s.maneuver, at = [m.location[1], m.location[0]];
      let bi = j, bd = Infinity;                       // find where this step starts on the line
      for (let i = j; i < line.length; i++) { const dd = metres(line[i], at); if (dd < bd) { bd = dd; bi = i; } if (dd > bd + 200) break; }
      j = bi;
      const name = s.name ? ' onto ' + s.name : '';
      let text;
      if (m.type === 'depart') text = 'Head off' + (s.name ? ' on ' + s.name : '');
      else if (m.type === 'arrive') text = 'You have arrived';
      else if (!m.modifier || m.modifier === 'straight') text = 'Continue straight' + name;
      else if (m.modifier === 'uturn') text = 'Make a U-turn';
      else text = 'Turn ' + m.modifier + name;
      return { idx: bi, text, say: text, arrow: m.type === 'arrive' ? 'arrive' : m.type.includes('roundabout') ? 'roundabout' : OSRM_ARROWS[m.modifier] || 'straight' };
    });
    return { line, km: r.distance / 1000, sec: r.duration, steps, basic: true };
  }

  // This is a walking, riding and rolling app, so routes stick to footpaths and paths, and only use
  // the road where there's no other way. (Below 1 = preferred, above 1 = avoided.) Keep the preference
  // gentle: many shared paths are mapped as cycleways, which don't get it, so a strong one sends
  // people on long detours around a perfectly good path.
  const ON_FOOT = { walkway_factor: 0.7, sidewalk_factor: 0.7, driveway_factor: 8, alley_factor: 3 };
  const COSTING = {
    walk: ['pedestrian', { ...ON_FOOT }],
    wheelchair: ['pedestrian', { ...ON_FOOT, type: 'wheelchair', step_penalty: 43200 }],
    bike: ['bicycle', { bicycle_type: 'Hybrid', use_roads: 0, avoid_bad_surfaces: 0.8 }],
  };
  const NO_STAIRS = ['wheelchair', 'bike'];
  const OFF_ROAD = ['footway', 'sidewalk', 'path', 'pedestrian', 'pedestrian_crossing', 'cycleway', 'steps', 'mountain_bike'];
  const MAX_AVOID = 50;   // the directions service takes no more

  // What the route is made of: how much is off the road, and the middle of every set of stairs.
  async function inspect(plan, costing) {
    const body = { encoded_polyline: plan.shape, costing: costing[0], costing_options: { [costing[0]]: costing[1] }, shape_match: 'walk_or_snap',
      filters: { action: 'include', attributes: ['edge.use', 'edge.length', 'edge.sidewalk', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape'] } };
    const d = await getJSON('https://valhalla1.openstreetmap.de/trace_attributes', 12000, { method: 'POST', body: JSON.stringify(body) });
    const line = decode(d.shape, 6), stairs = [];
    let off = 0, all = 0;
    for (const e of d.edges) {
      all += e.length;
      if (OFF_ROAD.includes(e.use) || (e.sidewalk && e.sidewalk !== 'none')) off += e.length;
      if (e.use === 'steps') {
        const a = e.begin_shape_index, b = e.end_shape_index, m = (a + b) >> 1;
        stairs.push(b - a > 1 ? line[m] : [(line[a][0] + line[b][0]) / 2, (line[a][1] + line[b][1]) / 2]);
      }
    }
    return { paths: all ? off / all : null, stairs };
  }

  // avoid: [[lat, lng]] reported barriers to route around. also: other spots to steer clear of if there's room.
  // The result has: paths (share on footpaths, 0 to 1), hasStairs, checked (false = couldn't check for stairs).
  async function route(from, to, mode, avoid = [], also = []) {
    const costing = COSTING[mode], [name, options] = costing;
    const ask = async points => {
      const body = { locations: [{ lat: from[0], lon: from[1] }, { lat: to[0], lon: to[1] }], costing: name, costing_options: { [name]: options },
        directions_options: { units: 'kilometers', language: 'en-US' } };
      if (points.length) body.exclude_locations = points.slice(0, MAX_AVOID).map(p => ({ lat: p[0], lon: p[1] }));
      const plan = await valhalla(body);
      plan.hasStairs = plan.steps.some(s => s.arrow === 'stairs');
      try { const i = await inspect(plan, costing); plan.stairs = i.stairs; plan.paths = i.paths; plan.hasStairs = i.stairs.length > 0; plan.checked = true; } catch (e) { plan.stairs = []; plan.checked = false; }
      return plan;
    };
    const attempt = async (points, extra) => {
      let plan = await ask(points);
      // Stairs on a wheelchair or bike route: block those stairs and look again, a few times.
      const found = [];
      for (let i = 0; i < 4 && plan.stairs.length && NO_STAIRS.includes(mode); i++) {
        found.push(...plan.stairs);
        try { plan = await ask([...found, ...points]); } catch (e) { break; }   // no way without them
      }
      return prepare(Object.assign(plan, extra));
    };
    // Give up the least important things first.
    const tries = [[[...avoid, ...also], { avoided: avoid.length }]];
    if (also.length) tries.push([avoid, { avoided: avoid.length }]);
    if (avoid.length) tries.push([[], { avoided: 0, couldntAvoid: true }]);
    for (const [points, extra] of tries) try { return await attempt(points, extra); } catch (e) {}
    return prepare(Object.assign(await osrm(from, to, mode), { avoided: 0, checked: false }));
  }

  return { ll, metres, bearing, angleDiff, ahead, circle, decode, nearest, snap, prepare, getJSON, matches, search, route };
})();
