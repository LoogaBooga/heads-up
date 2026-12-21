// Heads Up! app logic. Alerts and profile are kept in this browser (localStorage)
// for now; see README.md for moving them to a shared backend.
{
  const KEY = 'headsup.v1', OLD_KEY = 'kerbside.v1';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { ll, metres, bearing, angleDiff } = Geo;

  // ---------- Storage ----------
  function load() {
    for (const k of [KEY, OLD_KEY]) {
      try {
        const s = JSON.parse(localStorage.getItem(k));
        if (s && s.alerts) {
          if (s.alerts.some(a => a.source === 'sample' && a.lat > -30)) s.alerts = s.alerts.filter(a => a.source !== 'sample').concat(sampleAlerts());
          return s;
        }
      } catch (e) { /* storage unavailable or corrupt */ }
    }
    return { alerts: sampleAlerts(), votes: {}, trips: [], profile: {} };
  }
  const state = load();
  state.profile = Object.assign({ name: '', mode: 'walk', voice: true, reports: 0, view: '3d', warn: 200, checkedBefore: 0 }, state.profile);
  if (!state.profile.id) state.profile.id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const userId = state.profile.id;
  // Version 2: only five report types. Convert older reports where the meaning is the same; drop the rest.
  if ((state.v || 1) < 2) {
    const OLD = { lift: ['lift'], surface: ['surface'], closed: ['blocked'], works: ['blocked', 'roadworks'] };
    state.alerts = state.alerts.filter(a => a.source !== 'sample' && OLD[a.type]).map(a => ({
      id: a.id, type: OLD[a.type][0], sub: OLD[a.type][1] || null, note: a.note || '', lat: a.lat, lng: a.lng,
      created: a.created, lastStillThere: a.created, by: userId, byName: a.by || 'You',
      stillThere: 0, fixed: 0, notThere: 0, responders: {}, source: a.source,
    })).concat(sampleAlerts());
    state.profile.checkedBefore = Math.max(0, Object.keys(state.votes || {}).length - state.profile.reports);
    state.votes = {};
    state.v = 2;
  }
  state.alerts = state.alerts.filter(a => TYPES[a.type]);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };

  // ---------- Small helpers ----------
  // Types with "Fixed" expire after STALE_DAYS without a "Still there"; "Not there" types stay until removed.
  const isLive = a => TYPES[a.type].notThereOnly || (a.lastStillThere || a.created) + STALE_DAYS * 864e5 > Date.now();
  const live = () => state.alerts.filter(isLive);
  const label = a => TYPES[a.type].label + (a.sub && TYPES[a.type].subtypes ? ' · ' + TYPES[a.type].subtypes[a.sub].label : '');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const affects = (a, mode = state.profile.mode) => TYPES[a.type].modes.includes(mode);
  const at = a => [a.lat, a.lng];
  const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const fmtDur = ms => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fmtDist = m => m < 1000 ? (m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km';
  const bubble = (type, extra = '') => `<div class="bubble ${extra}" style="--bg:${TYPES[type].bg}">${TYPES[type].emoji}</div>`;

  let toastTimer;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
  }
  function say(text) {
    if (!state.profile.voice || !('speechSynthesis' in window)) return;
    try { const u = new SpeechSynthesisUtterance(text); u.lang = 'en-AU'; speechSynthesis.speak(u); } catch (e) {}
  }

  // ---------- Map ----------
  const BLANK = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9eef3' } }] };
  const map = new maplibregl.Map({
    container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
    center: ll(DEFAULT_CENTRE), zoom: 15.5, attributionControl: { compact: true }, maxPitch: 70,
  });
  let fellBack = false;
  const doneLoading = () => $('loading').classList.add('gone');
  map.once('idle', doneLoading);
  setTimeout(doneLoading, 12000);
  map.on('error', () => {
    if (!fellBack && !map.isStyleLoaded()) { fellBack = true; map.setStyle(BLANK); doneLoading(); toast("Street map can't load here. It will on your own link."); }
  });
  const empty = { type: 'FeatureCollection', features: [] };
  map.on('style.load', () => {
    for (const id of ['zones', 'route', 'trail']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty });
    map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': '#8b6cff', 'fill-opacity': 0.12 } });
    map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': '#8b6cff', 'line-width': 2, 'line-dasharray': [2, 2] } });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 13 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#4c7dff', 'line-width': 8 } });
    map.addLayer({ id: 'trail-line', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ff8a7a', 'line-width': 4, 'line-opacity': 0.8 } });
    drawZones(); drawRoute(); drawTrail();
  });
  const setData = (id, data) => map.getSource(id)?.setData(data);
  const lineFeature = pts => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map(ll) } });

  // Alert bubbles
  // MapLibre positions the marker element with transform, so animations go on the inner .pin-in.
  let markers = {};
  function drawMap(dropId) {
    Object.values(markers).forEach(m => m.remove()); markers = {};
    for (const a of live()) {
      const t = TYPES[a.type], el = document.createElement('div');
      el.className = 'pin' + (affects(a) ? '' : ' faded') + (t.barrier && affects(a) && state.profile.mode === 'wheelchair' ? ' barrier' : '');
      el.innerHTML = `<div class="pin-in${a.id === dropId ? ' drop' : ''}">${bubble(a.type)}</div>`;
      el.title = label(a);
      el.addEventListener('click', () => { if (!nav) { setFollow(false); map.easeTo({ center: ll(at(a)), duration: 400 }); } });
      const pop = new maplibregl.Popup({ offset: 46, closeButton: false, maxWidth: '280px' }).setHTML(popupHtml(a));
      pop.on('open', () => el.firstChild.classList.add('active'));
      pop.on('close', () => el.firstChild.classList.remove('active'));
      markers[a.id] = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(ll(at(a))).setPopup(pop).addTo(map);
    }
    drawZones(); countAlerts();
  }
  function countAlerts() { const n = live().filter(a => affects(a)).length; $('alert-count').textContent = n || ''; }
  // Pin fades and shrinks out, then goes.
  function removePin(id) {
    const m = markers[id]; if (!m) return;
    delete markers[id];
    m.getPopup().remove();
    m.getElement().firstChild.classList.add('leaving');
    setTimeout(() => m.remove(), reduced() ? 200 : 320);
    drawZones(); countAlerts();
  }
  function drawZones() {
    setData('zones', { type: 'FeatureCollection', features: live().filter(a => TYPES[a.type].radius)
      .map(a => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [Geo.circle(at(a), TYPES[a.type].radius)] } })) });
  }
  // The buttons other users get on a report. kind: 'stillThere' | 'fixed' | 'notThere'.
  const RESPONSES = { stillThere: '👍 Still there', fixed: '🔧 Fixed', notThere: '🙅 Not there' };
  const choices = a => TYPES[a.type].notThereOnly ? ['notThere'] : ['stillThere', 'fixed'];
  function counts(a) {
    return TYPES[a.type].notThereOnly ? `🙅 Not there ${a.notThere}/${REMOVE_AFTER}`
      : `👍 Still there ${a.stillThere} · 🔧 Fixed ${a.fixed}/${REMOVE_AFTER}`;
  }
  function responseButtons(a) {
    if (a.by === userId) return '<p class="mine">You reported this</p>';
    const mine = a.responders[userId];
    return `<div class="row">${choices(a).map(k => mine
      ? `<button class="used" disabled aria-pressed="${mine === k}">${mine === k ? '✓ ' + RESPONSES[k].slice(RESPONSES[k].indexOf(' ') + 1) : RESPONSES[k]}</button>`
      : `<button data-respond="${k}" data-id="${esc(a.id)}">${RESPONSES[k]}</button>`).join('')}</div>`;
  }
  function popupHtml(a) {
    return `<div class="pop">${bubble(a.type)}<div><b>${esc(label(a))}</b>
      ${a.note ? `<p>${esc(a.note)}</p>` : ''}
      ${a.photo ? `<img class="photo" src="${esc(a.photo)}" alt="Photo of the ${esc(label(a).toLowerCase())}">` : ''}
      <small>${a.by === userId ? 'You' : esc(a.byName || 'Someone')} · ${ago(a.created)}</small>
      <small>${counts(a)}</small>
      ${responseButtons(a)}</div></div>`;
  }

  // One response per user per report. Three different users pressing "Fixed" (or "Not there"
  // on surface reports) removes it; "Still there" keeps it from expiring.
  function respond(id, kind, user = userId) {
    const a = state.alerts.find(x => x.id === id);
    if (!a || a.by === user || a.responders[user] || !choices(a).includes(kind)) return false;
    a.responders[user] = kind; a[kind]++;
    if (kind === 'stillThere') a.lastStillThere = Date.now();
    if (user === userId) state.votes[id] = kind;
    const gone = a[TYPES[a.type].notThereOnly ? 'notThere' : 'fixed'] >= REMOVE_AFTER;
    if (gone) { state.alerts = state.alerts.filter(x => x !== a); removePin(id); }
    else if (markers[id]) {   // update the open card in place, without replaying its slide-up
      const pop = markers[id].getPopup().setHTML(popupHtml(a));
      pop.getElement()?.querySelector('.maplibregl-popup-content')?.classList.add('still');
    }
    save(); renderAlerts(); renderProfile();
    if (user === userId) toast(gone ? 'Thanks! Report removed ✨' : kind === 'stillThere' ? 'Thanks! Report confirmed 👍' : `Thanks! It goes once ${REMOVE_AFTER} people agree`);
    return true;
  }
  // Pressed: a quick tick on the button, then it shows as used.
  function tick(btn, done) {
    btn.closest('.row, .banner-actions')?.querySelectorAll('button').forEach(b => (b.disabled = true));
    btn.classList.add('used');
    btn.innerHTML = '<span class="tick" aria-hidden="true">✓</span> ' + esc(btn.textContent.replace(/^\S+\s/, ''));
    setTimeout(done, 280);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-respond]');
    if (b && !b.disabled) tick(b, () => respond(b.dataset.id, b.dataset.respond));
  });

  // ---------- You: the GPS arrow ----------
  const meEl = document.createElement('div');
  meEl.className = 'me';
  meEl.innerHTML = '<svg viewBox="0 0 48 48"><path d="M24 4 40 42 24 34 8 42Z" fill="#4c7dff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/></svg>';
  const me = new maplibregl.Marker({ element: meEl, rotationAlignment: 'map', pitchAlignment: 'map' });
  let meShown = false, myPos = null, heading = null, speed = 0, lastFix = null, follow = false, compass = null;

  function camera(instant) {
    if (!myPos) return;
    const three = state.profile.view === '3d', h = map.getContainer().clientHeight;
    map.easeTo({
      center: ll(myPos), bearing: heading ?? map.getBearing(), pitch: three ? 60 : 0, zoom: three ? 17.6 : 17,
      padding: { top: three ? h * 0.38 : h * 0.15, bottom: 0, left: 0, right: 0 }, duration: instant ? 0 : 600,
    });
  }
  function setFollow(on) {
    follow = on; $('btn-locate').classList.toggle('off', !on && !!myPos);
    if (on) camera();
  }
  map.on('dragstart', e => { if (e.originalEvent) setFollow(false); });

  // Phone compass, for pointing the arrow when you're standing still.
  function startCompass() {
    const D = window.DeviceOrientationEvent;
    if (!D || startCompass.on) return;
    const on = () => { startCompass.on = true; addEventListener('deviceorientationabsolute', onTurn, true); addEventListener('deviceorientation', onTurn, true); };
    if (typeof D.requestPermission === 'function') D.requestPermission().then(r => r === 'granted' && on()).catch(() => {});
    else on();
  }
  function onTurn(e) {
    const h = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? (360 - e.alpha) % 360 : null);
    if (h == null) return;
    compass = h;
    if (speed < 1) { heading = h; me.setRotation(h); }
  }

  function onPosition(lat, lng, accuracy = 10, gpsHeading = null, gpsSpeed = null) {
    const p = [lat, lng];
    speed = gpsSpeed ?? (lastFix ? metres(lastFix.p, p) / Math.max(0.5, (Date.now() - lastFix.t) / 1000) : 0);
    if (gpsHeading != null && !isNaN(gpsHeading) && speed > 0.6) heading = gpsHeading;
    else if (lastFix && metres(lastFix.p, p) > 5) heading = bearing(lastFix.p, p);
    else if (compass != null && speed < 1) heading = compass;
    if (!lastFix || metres(lastFix.p, p) > 5) lastFix = { p, t: Date.now() };

    me.setLngLat(ll(p)).setRotation(heading ?? 0);
    if (!meShown) { me.addTo(map); meShown = true; }
    const first = !myPos;
    myPos = p;
    if (first && !nav && !trip) map.jumpTo({ center: ll(p), zoom: 16 });
    if (trip) recordTrip(p, accuracy);
    if (nav) navUpdate(p);
    checkAhead(p);
    if (follow) camera();
  }

  let watchId = null, gpsWarned = false;
  function watchGps() {
    if (watchId !== null || !navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(
      pos => { if (!sim) onPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, pos.coords.heading, pos.coords.speed); },
      () => { watchId = null; if (!gpsWarned) { gpsWarned = true; toast('Location is off. Turn it on for directions, or try Simulate in Profile.'); } },
      { enableHighAccuracy: true, maximumAge: 1000 });
  }
  $('btn-locate').addEventListener('click', () => {
    startCompass(); watchGps();
    if (myPos) setFollow(true); else toast('Finding you... 📍');
  });

  // ---------- Alerts on approach ----------
  // Warn once when an alert is ahead of you (on your route, or in the direction you're
  // heading and getting closer) and within your warning distance.
  const warned = new Map(), lastDist = new Map();
  function checkAhead(p) {
    const W = +state.profile.warn;
    for (const a of live()) {
      markers[a.id]?.getElement().firstChild.classList.toggle('near', metres(p, at(a)) <= 100 + (TYPES[a.type].radius || 0));
    }
    for (const a of live()) {
      if (!affects(a)) continue;
      const r = TYPES[a.type].radius || 0, d = Math.max(0, metres(p, at(a)) - r), prev = lastDist.get(a.id);
      lastDist.set(a.id, d);
      if (Date.now() - (warned.get(a.id) || 0) < 30 * 6e4) continue;   // not again for 30 min
      let ahead, dist = d;
      const onRoute = nav?.plan.onRoute.get(a.id);
      if (onRoute != null) {
        dist = Math.max(0, onRoute - r - nav.along);
        ahead = onRoute + r > nav.along && dist <= W;
      } else {
        const closing = prev != null && d < prev - 1;
        const facing = heading == null || d < 25 || angleDiff(heading, bearing(p, at(a))) <= 70;
        ahead = d <= W && closing && facing;
      }
      if (ahead) { warned.set(a.id, Date.now()); warn(a, Math.round(dist), d === 0 && r > 0); break; }
    }
  }

  let bannerAlert = null, bannerTimer;
  function warn(a, d, inside) {
    const t = TYPES[a.type];
    bannerAlert = a;
    $('banner-bubble').style.setProperty('--bg', t.bg);
    $('banner-bubble').innerHTML = t.emoji;
    $('banner-title').textContent = inside ? `You're in a ${label(a).toLowerCase()}` : `${label(a)} · ${fmtDist(d)} ahead`;
    // Same buttons as the report itself.
    const [k1, k2] = choices(a), canRespond = a.by !== userId && !a.responders[userId];
    $('banner-yes').hidden = !canRespond || !k2; $('banner-no').hidden = !canRespond;
    $('banner-yes').disabled = $('banner-no').disabled = false; $('banner-yes').classList.remove('used'); $('banner-no').classList.remove('used');
    $('banner-yes').textContent = RESPONSES[k1]; $('banner-yes').dataset.kind = k1;
    $('banner-no').textContent = RESPONSES[k2 || k1]; $('banner-no').dataset.kind = k2 || k1;
    $('banner-sub').textContent = a.note || 'Reported ' + ago(a.created);
    $('banner').classList.toggle('barrier', t.barrier && state.profile.mode === 'wheelchair');
    $('banner').hidden = false;
    clearTimeout(bannerTimer); bannerTimer = setTimeout(() => ($('banner').hidden = true), 15000);
    try { navigator.vibrate?.([120, 80, 120]); } catch (e) {}
    say(inside ? `Heads up! You're in a ${label(a)}.` : `Heads up! ${label(a)}, ${fmtDist(d).replace(' m', ' metres').replace(' km', ' kilometres')} ahead.`);
  }
  for (const id of ['banner-yes', 'banner-no']) $(id).addEventListener('click', e => {
    const b = e.currentTarget, a = bannerAlert;
    if (!a || b.disabled) return;
    tick(b, () => { respond(a.id, b.dataset.kind); setTimeout(() => ($('banner').hidden = true), 250); });
  });

  // ---------- Trips (distance tracking) ----------
  let trip = null, sim = null;
  function startTrip(simulated, guided) {
    trip = { start: Date.now(), mode: state.profile.mode, km: 0, path: [], simulated, guided, zones: new Set() };
    warned.clear(); lastDist.clear();
    $('btn-trip').textContent = 'Finish trip'; $('btn-trip').classList.add('on');
    $('trip-hud').hidden = !!guided; tickHud(); drawTrail();
    setFollow(true);
  }
  function recordTrip(p, accuracy) {
    if (accuracy > 35) return;                     // ignore poor GPS fixes so km totals stay honest
    const last = trip.path[trip.path.length - 1], step = last ? metres(last, p) : 0;
    if (!last || (step > 4 && step < 500)) { trip.km += step / 1000; trip.path.push(p); drawTrail(); }
    for (const a of live()) if (TYPES[a.type].radius && metres(p, at(a)) < TYPES[a.type].radius) trip.zones.add(a.type);
  }
  function drawTrail() { setData('trail', trip && trip.path.length > 1 ? lineFeature(trip.path) : empty); }
  function endTrip() {
    stopSim();
    const t = trip; trip = null;
    $('btn-trip').textContent = 'Start trip'; $('btn-trip').classList.remove('on'); $('trip-hud').hidden = true;
    drawTrail();
    if (!t) return;
    if (t.km >= 0.01) {
      state.trips.unshift({ start: t.start, end: Date.now(), mode: t.mode, km: +t.km.toFixed(3), simulated: !!t.simulated, guided: !!t.guided, magpie: t.zones.has('magpie') });
      save(); renderProfile();
      toast(`Trip saved: ${t.km.toFixed(2)} km 🎉`);
    } else toast('Trip too short to save');
  }
  function tickHud() {
    if (!trip) return;
    $('hud-km').textContent = trip.km.toFixed(2) + ' km';
    $('hud-time').textContent = fmtDur(Date.now() - trip.start);
    setTimeout(tickHud, 1000);
  }
  $('btn-trip').addEventListener('click', () => {
    if (trip) return nav ? endNav() : endTrip();
    startCompass(); watchGps(); startTrip(false, false);
  });

  // Pretend movement along a line, for testing without GPS.
  function simulate(points, metresPerTick = 10) {
    stopSim();
    const pts = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1], n = Math.max(1, Math.round(metres(a, b) / metresPerTick));
      for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    pts.push(points[points.length - 1]);
    let i = 0;
    sim = setInterval(() => {
      if (i >= pts.length) { stopSim(); if (nav) arrive(); else if (trip) endTrip(); return; }
      onPosition(pts[i][0], pts[i][1], 5, null, 1.4); i++;
    }, 160);
  }
  function stopSim() { if (sim) { clearInterval(sim); sim = null; } }
  $('btn-sim').addEventListener('click', () => {
    if (nav) endNav(); else if (trip) endTrip();
    showTab('map'); lastFix = null;
    onPosition(SIM_ROUTE[0][0], SIM_ROUTE[0][1], 5);
    startTrip(true, false); simulate(SIM_ROUTE);
  });

  // ---------- Search ----------
  let searchTimer, searchSeq = 0;
  const near = () => myPos || [map.getCenter().lat, map.getCenter().lng];
  function showResults(list, note) {
    $('results').innerHTML = (note ? `<li class="note">${esc(note)}</li>` : '') + list.map((r, i) =>
      `<li><button type="button" data-r="${i}"><b>${esc(r.name)}</b><span>${esc(r.detail)}</span></button></li>`).join('');
    $('results').hidden = !list.length && !note;
    showResults.list = list;
  }
  async function search(q, pressed) {
    const seq = ++searchSeq;
    let res = [];
    try { res = await Geo.photon(q, near()); } catch (e) {}
    if (!res.length && pressed) { try { res = await Geo.nominatim(q, near()); } catch (e) {} }
    if (seq !== searchSeq) return;
    if (res.length) showResults(res);
    else showResults([], pressed ? "Couldn't find that. Try adding the suburb." : 'Press 🔎 to search');
  }
  $('q').addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = $('q').value.trim();
    if (q.length < 3) return showResults([]);
    searchTimer = setTimeout(() => search(q, false), 450);
  });
  $('search').addEventListener('submit', e => { e.preventDefault(); const q = $('q').value.trim(); if (q) { clearTimeout(searchTimer); search(q, true); } });
  $('results').addEventListener('click', e => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    const r = showResults.list[+b.dataset.r];
    showResults([]); $('q').value = r.name; $('q').blur();
    planTo(r);
  });

  // ---------- Route preview ----------
  let plan = null, dest = null;
  function drawRoute() { setData('route', plan ? lineFeature(plan.line) : empty); }

  async function planTo(r, from) {
    dest = r;
    if (nav) endNav();
    showTab('map'); $('sheet-route').hidden = false;
    $('route-title').textContent = r.name;
    $('route-sum').textContent = 'Finding the best way... 🧭';
    $('route-alerts').innerHTML = ''; $('route-go').disabled = $('route-sim').disabled = true;
    from = from || myPos;
    if (!from) { from = near(); toast('Starting from the map centre. Turn on location to start from you.'); }
    const mode = state.profile.mode;
    // Route around reported barriers that matter for how you travel.
    const avoid = live().filter(a => TYPES[a.type].barrier && affects(a, mode) && metres(at(a), from) > 40 && metres(at(a), [r.lat, r.lng]) > 40).map(at);
    try { plan = await Geo.route(from, [r.lat, r.lng], mode, avoid); }
    catch (e) { plan = null; $('route-sum').textContent = "Couldn't reach the directions service. Check your connection and try again."; return; }
    if (dest !== r) return;
    plan.from = from;
    markOnRoute(plan);
    drawRoute();
    const b = plan.line.reduce((bb, p) => bb.extend(ll(p)), new maplibregl.LngLatBounds(ll(plan.line[0]), ll(plan.line[0])));
    map.fitBounds(b, { padding: { top: 90, bottom: $('sheet-route').offsetHeight + 30, left: 40, right: 40 }, pitch: 0, bearing: 0, maxZoom: 17 });
    setFollow(false);
    const mins = Math.max(1, Math.round(plan.total / MODES[mode].speed / 60));
    const notes = [];
    if (plan.avoided) notes.push(`Avoiding ${plan.avoided} reported barrier${plan.avoided > 1 ? 's' : ''} ✨`);
    if (plan.couldntAvoid) notes.push("Couldn't find a way around every barrier");
    if (plan.basic) notes.push('Backup directions: may not suit wheelchairs');
    $('route-sum').textContent = `${MODES[mode].emoji} ${fmtDist(plan.total)} · about ${mins} min` + (notes.length ? ' · ' + notes.join(' · ') : '');
    const hits = live().filter(a => plan.onRoute.has(a.id)).sort((x, y) => plan.onRoute.get(x.id) - plan.onRoute.get(y.id));
    $('route-alerts').innerHTML = hits.length ? hits.map(a => `<li>${bubble(a.type)}<div><b>${esc(label(a))}</b><small>${fmtDist(plan.onRoute.get(a.id))} into the trip</small></div></li>`).join('')
      : '<li class="empty">No alerts on this route 🎉</li>';
    $('route-go').disabled = $('route-sim').disabled = false;
  }
  // Which alerts sit on the route, and how far along it.
  function markOnRoute(p) {
    p.onRoute = new Map();
    for (const a of live()) {
      if (!affects(a)) continue;
      const n = Geo.nearest(p, at(a));
      if (n.dist <= 30 + (TYPES[a.type].radius || 0)) p.onRoute.set(a.id, n.along);
    }
  }
  function cancelRoute() { plan = null; dest = null; drawRoute(); $('sheet-route').hidden = true; }
  $('route-cancel').addEventListener('click', cancelRoute);
  $('route-go').addEventListener('click', () => startNav(false));
  $('route-sim').addEventListener('click', () => startNav(true));

  // ---------- Turn-by-turn ----------
  let nav = null;
  function startNav(simulated) {
    if (!plan) return;
    startCompass();
    if (!simulated) watchGps();
    nav = { plan, seg: 0, along: 0, off: 0, lastReroute: 0, spoke: new Set(), simulated };
    $('sheet-route').hidden = true; $('search').hidden = true;
    $('turn').hidden = false; $('navbar').hidden = false; $('btn-trip').hidden = true;
    if (simulated) { stopSim(); lastFix = null; onPosition(plan.line[0][0], plan.line[0][1], 5); }
    startTrip(simulated, true);
    const s0 = plan.steps[0];
    if (s0) { say(s0.say); nav.spoke.add(0); }
    if (myPos) navUpdate(myPos);
    if (simulated) simulate(plan.line, 8);
  }
  function navUpdate(p) {
    const P = nav.plan, n = Geo.nearest(P, p, nav.seg - 3);
    nav.seg = n.i; nav.along = n.along;
    // Off the route for a few fixes in a row: find a new way.
    if (n.dist > 35) { if (++nav.off >= 3 && Date.now() - nav.lastReroute > 15000) reroute(p); } else nav.off = 0;
    const left = P.total - n.along;
    if (left < 15 || (dest && metres(p, [dest.lat, dest.lng]) < 20)) return arrive();
    let k = P.steps.findIndex(s => s.along > n.along + 3);
    if (k < 0) k = P.steps.length - 1;
    const s = P.steps[k], d = Math.max(0, s.along - n.along);
    $('turn-arrow').textContent = s.arrow;
    $('turn-dist').textContent = fmtDist(d);
    $('turn-text').textContent = s.text;
    const announceAt = state.profile.mode === 'bike' ? 120 : 50;
    if (d <= announceAt && !nav.spoke.has(k)) { nav.spoke.add(k); say(d > 20 ? `In ${Math.round(d / 10) * 10} metres, ${s.text}` : s.text); }
    const secs = left / MODES[state.profile.mode].speed;
    $('nav-left').textContent = fmtDist(left);
    $('nav-min').textContent = Math.max(1, Math.round(secs / 60)) + ' min';
    $('nav-eta').textContent = new Date(Date.now() + secs * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  async function reroute(p) {
    nav.lastReroute = Date.now(); nav.off = 0;
    toast('Finding a new way... 🔄'); say('Re-routing');
    const mode = state.profile.mode;
    const avoid = live().filter(a => TYPES[a.type].barrier && affects(a, mode) && metres(at(a), p) > 40 && metres(at(a), [dest.lat, dest.lng]) > 40).map(at);
    try {
      const np = await Geo.route(p, [dest.lat, dest.lng], mode, avoid);
      if (!nav) return;
      markOnRoute(np); plan = np; nav.plan = np; nav.seg = 0; nav.spoke = new Set(); drawRoute();
    } catch (e) { toast("Couldn't get new directions. Keep going or try again."); }
  }
  function arrive() {
    if (!nav) return;
    say("You've arrived. Nice one!");
    toast("You've arrived! 🎉");
    endNav();
  }
  function endNav() {
    nav = null; plan = null;
    $('turn').hidden = true; $('navbar').hidden = true; $('search').hidden = false; $('btn-trip').hidden = false;
    $('q').value = '';
    drawRoute(); endTrip();
    setFollow(false);
    map.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 800 });
  }
  $('nav-end').addEventListener('click', endNav);

  // ---------- Reporting ----------
  let reporting = false, chosen = null, chosenSub = null, photo = null, quick = false;
  $('type-grid').innerHTML = Object.entries(TYPES).map(([k, t]) => `<button data-type="${k}" id="type-${k}">${bubble(k)}<span>${t.label}</span></button>`).join('');
  function canSend() { $('report-send').disabled = !chosen || (!!TYPES[chosen].subtypes && !chosenSub); }
  $('type-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    chosen = b.dataset.type; chosenSub = null;
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.toggle('on', x === b));
    // Second step (Footpath blocked): Hazard, Cars or Roadworks.
    const subs = TYPES[chosen].subtypes;
    $('sub-grid').innerHTML = subs ? Object.entries(subs).map(([k, st]) =>
      `<button data-sub="${k}" id="sub-${k}"><div class="bubble" style="--bg:${TYPES[chosen].bg}">${st.emoji}</div><span>${st.label}</span></button>`).join('') : '';
    $('sub-step').hidden = !subs;
    $('photo-step').hidden = !TYPES[chosen].photo;
    if (subs) $('sub-step').scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    canSend();
  });
  $('sub-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-sub]'); if (!b) return;
    chosenSub = b.dataset.sub;
    document.querySelectorAll('#sub-grid button').forEach(x => x.classList.toggle('on', x === b));
    canSend();
  });
  // Photos are shrunk to 800 px JPEG so they fit in the phone's storage.
  $('report-photo').addEventListener('change', e => {
    const f = e.target.files[0]; photo = null; $('photo-preview').hidden = true;
    if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 800 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      photo = c.toDataURL('image/jpeg', 0.7); URL.revokeObjectURL(url);
      $('photo-preview').src = photo; $('photo-preview').hidden = false;
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast("Couldn't read that photo"); };
    img.src = url;
  });
  function startReport() {
    if (tab !== 'map') showTab('map');
    reporting = true; chosen = null; chosenSub = null; photo = null;
    quick = !!(trip && myPos);  // on the move: report right where you are
    $('report-hint').textContent = quick ? 'Reporting right where you are.' : 'Move the map so the circle sits on the spot, then pick one.';
    $('report-note').value = ''; $('report-photo').value = ''; $('photo-preview').hidden = true;
    $('sub-step').hidden = true; $('photo-step').hidden = true; canSend();
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.remove('on'));
    $('sheet-report').hidden = false; $('crosshair').hidden = quick;
  }
  function endReport() { reporting = false; $('sheet-report').hidden = true; $('crosshair').hidden = true; }
  $('btn-report').addEventListener('click', () => (reporting ? endReport() : startReport()));
  $('report-cancel').addEventListener('click', endReport);
  $('report-send').addEventListener('click', () => {
    if ($('report-send').disabled) return;
    const c = map.getCenter(), p = quick ? myPos : [c.lat, c.lng], now = Date.now();
    const a = {
      id: 'a' + now.toString(36) + Math.random().toString(36).slice(2, 6), type: chosen, sub: chosenSub,
      note: $('report-note').value.trim().slice(0, 280), lat: p[0], lng: p[1], created: now, lastStillThere: now,
      by: userId, byName: state.profile.name || 'Someone', stillThere: 0, fixed: 0, notThere: 0, responders: {}, source: 'user',
    };
    if (photo && TYPES[chosen].photo) a.photo = photo;
    state.alerts.push(a); state.profile.reports++;
    warned.set(a.id, now);
    try { save(); } catch (e) {}
    endReport(); drawMap(a.id); renderProfile();
    showSuccess();
    toast('Report posted. Thanks for looking out for everyone 💛');
  });
  let successTimer;
  function showSuccess() {
    const el = $('success');
    el.hidden = false; el.classList.remove('out'); void el.offsetWidth; el.classList.add('in');
    clearTimeout(successTimer);
    successTimer = setTimeout(() => { el.classList.add('out'); successTimer = setTimeout(() => { el.hidden = true; el.classList.remove('in', 'out'); }, 250); }, 1000);
  }

  // ---------- Tabs ----------
  let tab = 'map';
  function showTab(name) {
    if (reporting) endReport();
    tab = name;
    document.querySelectorAll('#tabs button').forEach(b => b.toggleAttribute('aria-current', b.dataset.tab === name));
    $('sheet-alerts').hidden = name !== 'alerts';
    $('sheet-profile').hidden = name !== 'profile';
    if (name !== 'map') $('sheet-route').hidden = true; else if (plan && !nav) $('sheet-route').hidden = false;
    if (name === 'alerts') renderAlerts();
    if (name === 'profile') renderProfile();
  }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // ---------- Alerts list ----------
  function renderAlerts() {
    const only = $('only-mine').checked, here = near(), wc = state.profile.mode === 'wheelchair';
    const rows = live().filter(a => !only || affects(a)).map(a => ({ a, d: metres(here, at(a)) }))
      .sort((x, y) => (wc && TYPES[y.a.type].barrier) - (wc && TYPES[x.a.type].barrier) || x.d - y.d);
    $('alert-list').innerHTML = rows.length ? rows.map(({ a, d }) => `
      <li class="${wc && TYPES[a.type].barrier ? 'barrier' : ''}" data-go="${esc(a.id)}">${bubble(a.type)}
        <div><b>${esc(label(a))}</b>${a.note ? `<span>${esc(a.note)}</span>` : ''}<small>${fmtDist(d)} away · ${ago(a.created)}</small></div></li>`).join('')
      : '<li class="empty">Nothing reported nearby. Lovely! ☀️</li>';
  }
  $('only-mine').addEventListener('change', renderAlerts);
  $('alert-list').addEventListener('click', e => {
    const li = e.target.closest('[data-go]'); if (!li) return;
    const a = state.alerts.find(x => x.id === li.dataset.go); if (!a) return;
    showTab('map'); setFollow(false);
    map.flyTo({ center: ll(at(a)), zoom: 17.5 });
    const m = markers[a.id]; if (m && !m.getPopup().isOpen()) m.togglePopup();
  });

  // ---------- Profile ----------
  function setMode(mode) {
    state.profile.mode = mode; save();
    document.querySelectorAll('#modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    drawMap(); renderAlerts();
  }
  document.querySelectorAll('#modes button').forEach(b => b.addEventListener('click', () => { setMode(b.dataset.mode); toast(`${MODES[b.dataset.mode].emoji} ${MODES[b.dataset.mode].label} mode`); }));
  function setView(v) {
    state.profile.view = v; save();
    document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v));
    if (follow) camera();
  }
  document.querySelectorAll('#views button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  $('p-name').addEventListener('input', e => { state.profile.name = e.target.value.trim(); save(); });
  $('p-voice').addEventListener('change', e => { state.profile.voice = e.target.checked; save(); if (e.target.checked) say('Voice on'); });
  $('p-warn').addEventListener('change', e => { state.profile.warn = +e.target.value; save(); });

  function renderProfile() {
    const p = state.profile, trips = state.trips;
    const total = trips.reduce((s, t) => s + t.km, 0), by = { walk: 0, bike: 0, wheelchair: 0 };
    trips.forEach(t => (by[t.mode] += t.km));
    const max = Math.max(...Object.values(by), 0.001), checked = p.checkedBefore + Object.keys(state.votes).length;
    $('p-name').value = p.name; $('p-voice').checked = p.voice; $('p-warn').value = String(p.warn);
    $('s-km').textContent = total.toFixed(1);
    $('mode-bars').innerHTML = Object.entries(MODES).map(([k, m]) => `
      <div class="bar"><span>${m.emoji} ${m.label}</span><div><i style="width:${(by[k] / max) * 100}%"></i></div><b>${by[k].toFixed(1)} km</b></div>`).join('');
    $('s-trips').textContent = trips.length; $('s-reports').textContent = p.reports; $('s-votes').textContent = checked;
    const badges = [
      ['👣', 'First steps', 'Finish a trip', trips.length >= 1],
      ['🧭', 'Navigator', 'Finish a guided route', trips.some(t => t.guided)],
      ['🔟', '10 km club', 'Travel 10 km in total', total >= 10],
      ['💯', 'Century', 'Travel 100 km in total', total >= 100],
      ['👀', 'Lookout', 'Post your first report', p.reports >= 1],
      ['🦸', 'Community hero', 'Post 10 reports', p.reports >= 10],
      ['✅', 'Fact checker', 'Respond to 5 reports', checked >= 5],
    ];
    $('badges').innerHTML = badges.map(([e, n, d, got]) => `<li class="${got ? 'got' : ''}"><i>${e}</i><b>${n}</b><span>${d}</span></li>`).join('');
    $('trip-list').innerHTML = trips.length ? trips.slice(0, 10).map(t => `
      <li><div class="bubble" style="--bg:#e6edff">${MODES[t.mode].emoji}</div><div><b>${t.km.toFixed(2)} km ${t.guided ? '· guided' : ''}</b>
      <small>${new Date(t.start).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${fmtDur(t.end - t.start)}${t.simulated ? ' · simulated' : ''}</small></div></li>`).join('')
      : '<li class="empty">No trips yet. Search somewhere or tap Start trip.</li>';
  }

  let resetArmed = false;
  $('btn-reset').addEventListener('click', e => {
    if (!resetArmed) { resetArmed = true; e.target.textContent = 'Tap again to erase'; setTimeout(() => { resetArmed = false; e.target.textContent = 'Reset all data'; }, 3000); return; }
    try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch (err) {}
    location.reload();
  });

  // ---------- Start ----------
  state.alerts = state.alerts.filter(isLive); save();
  setMode(state.profile.mode); setView(state.profile.view); renderProfile();
  watchGps();

  // Hooks for automated tests.
  window.HeadsUp = { onPosition, state, planTo, respond, get nav() { return nav; } };
}
