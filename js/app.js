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
  state.profile = Object.assign({ name: '', mode: 'walk', voice: true, reports: 0, view: '3d', warn: 200, checkedBefore: 0, admin: true }, state.profile);
  if (!state.profile.id) state.profile.id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const userId = state.profile.id;
  // Version 2: only five report types. Convert older reports where the meaning is the same; drop the rest.
  if ((state.v || 1) < 2) {
    const OLD = { lift: ['lift'], surface: ['surface'], closed: ['blocked'], works: ['blocked', 'roadworks'] };
    state.alerts = state.alerts.filter(a => a.source !== 'sample' && OLD[a.type]).map(a => ({
      id: a.id, type: OLD[a.type][0], sub: OLD[a.type][1] || null, note: a.note || '', lat: a.lat, lng: a.lng,
      created: a.created, lastStillThere: a.created, by: userId, byName: a.by || 'You',
      stillThere: 0, notThere: 0, responders: {}, source: a.source,
    })).concat(sampleAlerts());
    state.profile.checkedBefore = Math.max(0, Object.keys(state.votes || {}).length - state.profile.reports);
    state.votes = {};
    state.v = 2;
  }
  // Version 3: "Fixed" became "Not there"; trips became background distance per mode.
  if (state.v < 3) {
    for (const a of state.alerts) {
      a.notThere = (a.notThere || 0) + (a.fixed || 0); delete a.fixed;
      for (const u in a.responders || {}) if (a.responders[u] === 'fixed') a.responders[u] = 'notThere';
    }
    for (const id in state.votes) if (state.votes[id] === 'fixed') state.votes[id] = 'notThere';
    state.km = { walk: 0, bike: 0, wheelchair: 0 };
    for (const t of state.trips || []) if (!t.simulated && state.km[t.mode] != null) state.km[t.mode] += t.km;
    state.profile.routes = (state.trips || []).filter(t => t.guided && !t.simulated).length;
    delete state.trips;
    state.v = 3;
  }
  state.recent = state.recent || [];
  state.alerts = state.alerts.filter(a => TYPES[a.type]);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };

  // ---------- Small helpers ----------
  // Types with "Fixed" expire after STALE_DAYS without a "Still there"; "Not there" types stay until removed.
  // Admin: permanent reports never expire; reports that block routes matter to everyone.
  const isAdmin = () => !!state.profile.admin;
  const isLive = a => a.permanent || TYPES[a.type].notThereOnly || (a.lastStillThere || a.created) + STALE_DAYS * 864e5 > Date.now();
  const live = () => state.alerts.filter(isLive);
  const label = a => TYPES[a.type].label + (a.sub && TYPES[a.type].subtypes ? ' · ' + TYPES[a.type].subtypes[a.sub].label : '');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const affects = (a, mode = state.profile.mode) => !!a.block || TYPES[a.type].modes.includes(mode);
  const blocks = (a, mode = state.profile.mode) => !!a.block || (TYPES[a.type].barrier && affects(a, mode));
  const at = a => [a.lat, a.lng];
  const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const fmtDur = ms => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fmtDist = m => m < 1000 ? (m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km';
  const bubble = (type, extra = '') => `<div class="bubble ${extra}" style="--bg:${TYPES[type].bg}">${icon(TYPES[type].icon)}</div>`;

  // Show or hide with an animation: hiding plays the element's .closing animation first.
  function reveal(el, on) {
    clearTimeout(el.closeTimer);
    if (on) { el.classList.remove('closing'); el.hidden = false; return; }
    if (el.hidden) return;
    el.classList.add('closing');
    el.closeTimer = setTimeout(() => { el.hidden = true; el.classList.remove('closing'); }, reduced() ? 170 : 250);
  }
  let toastTimer;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; reveal(t, true);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => reveal(t, false), 3200);
  }
  function say(text) {
    if (!state.profile.voice || !('speechSynthesis' in window)) return;
    try { const u = new SpeechSynthesisUtterance(text); u.lang = 'en-AU'; speechSynthesis.speak(u); } catch (e) {}
  }

  // ---------- Map ----------
  const BLANK = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9eef3' } }] };
  const map = new maplibregl.Map({
    container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
    center: ll(DEFAULT_CENTRE), zoom: 3.2, attributionControl: false, maxPitch: 70,   // starts up in the sky
  });
  // Map credits (required by OpenStreetMap) sit bottom left, clear of the buttons.
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  // Start folded into the small (i) button; tap it to read the credits.
  const foldCredits = () => { const c = document.querySelector('.maplibregl-ctrl-attrib'); if (c) { c.classList.remove('maplibregl-compact-show'); c.removeAttribute('open'); } };
  map.once('load', foldCredits); map.once('idle', foldCredits);
  let fellBack = false;
  // Loading screen: the footpath draws in (and loops while we wait), then we fly down
  // from the sky to your live arrow.
  const loadStart = Date.now();
  let loaded = false, landed = false;
  function doneLoading() {
    if (loaded) return; loaded = true;
    setTimeout(() => { $('loading').classList.add('gone'); setTimeout(flyIn, 250); }, Math.max(0, 1500 - (Date.now() - loadStart)));
  }
  map.once('idle', doneLoading);
  setTimeout(doneLoading, 12000);
  function flyIn() {
    const three = state.profile.view === '3d', target = myPos || DEFAULT_CENTRE;
    const done = () => { landed = true; if (myPos) setFollow(true); };
    if (reduced()) { map.jumpTo({ center: ll(target), zoom: 16 }); return done(); }
    map.flyTo({ center: ll(target), zoom: myPos ? (three ? 17.6 : 17) : 15.5, pitch: myPos && three ? 60 : 0, bearing: myPos ? heading ?? 0 : 0,
      duration: 2600, curve: 1.6, essential: true });
    map.once('moveend', done);
  }
  map.on('error', () => {
    if (!fellBack && !map.isStyleLoaded()) { fellBack = true; map.setStyle(BLANK); doneLoading(); toast("Street map can't load here. It will on your own link."); }
  });
  const empty = { type: 'FeatureCollection', features: [] };
  map.on('style.load', () => {
    for (const id of ['zones', 'route']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty });
    map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': '#8b6cff', 'fill-opacity': 0.12 } });
    map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': '#8b6cff', 'line-width': 2, 'line-dasharray': [2, 2] } });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 13 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0a5cff', 'line-width': 8 } });
    // Hide clutter: park, garden and shelter symbols. (Bus and train stops stay.)
    const HIDE = ['park', 'garden', 'florist', 'shelter', 'picnic_site', 'grass', 'nature_reserve'];
    for (const id of ['poi_r1', 'poi_r7', 'poi_r20']) {
      const f = map.getLayer(id) && map.getFilter(id);
      if (f) map.setFilter(id, ['all', f, ['!', ['in', ['get', 'class'], ['literal', HIDE]]], ['!', ['in', ['get', 'subclass'], ['literal', HIDE]]]]);
    }
    drawZones(); drawRoute();
  });
  const setData = (id, data) => map.getSource(id)?.setData(data);
  const lineFeature = pts => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map(ll) } });

  // Alert bubbles
  // MapLibre positions the marker element with transform, so animations go on the inner .pin-in.
  let markers = {}, openCard = null;
  function drawMap(dropId) {
    Object.values(markers).forEach(m => m.remove()); markers = {};
    for (const a of live()) {
      const t = TYPES[a.type], el = document.createElement('div');
      el.className = 'pin' + (affects(a) ? '' : ' faded') + (pinBarrier(a) ? ' barrier' : '') + (isAdmin() && a.permanent ? ' perm' : '');
      el.innerHTML = `<div class="pin-in${a.id === dropId ? ' drop' : ''}">${bubble(a.type)}</div>`;
      el.title = label(a);
      el.addEventListener('click', () => { if (!nav) { setFollow(false); map.easeTo({ center: ll(at(a)), duration: 400 }); } });
      const pop = new maplibregl.Popup({ offset: 46, closeButton: false, maxWidth: '280px' }).setHTML(popupHtml(a));
      pop.on('open', () => { el.firstChild.classList.add('active'); openCard = { id: a.id, close: isClose(a) }; });
      pop.on('close', () => { el.firstChild.classList.remove('active'); if (openCard?.id === a.id) openCard = null; });
      markers[a.id] = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(ll(at(a))).setPopup(pop).addTo(map);
    }
    drawZones();
  }
  const pinBarrier = a => !!a.block || (TYPES[a.type].barrier && affects(a) && state.profile.mode === 'wheelchair');
  // Pin fades and shrinks out, then goes.
  function removePin(id) {
    const m = markers[id]; if (!m) return;
    delete markers[id];
    m.getPopup().remove();
    m.getElement().firstChild.classList.add('leaving');
    setTimeout(() => m.remove(), reduced() ? 200 : 320);
    drawZones();
  }
  function drawZones() {
    setData('zones', { type: 'FeatureCollection', features: live().filter(a => TYPES[a.type].radius)
      .map(a => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [Geo.circle(at(a), TYPES[a.type].radius)] } })) });
  }
  // The buttons other users get on a report. kind: 'stillThere' | 'notThere'.
  const RESPONSES = { stillThere: 'Still there', notThere: 'Not there' };
  const choices = a => TYPES[a.type].notThereOnly ? ['notThere'] : ['stillThere', 'notThere'];
  const isClose = a => !!myPos && metres(myPos, at(a)) <= NOT_THERE_RANGE;
  const FAR_HINT = `Get within ${NOT_THERE_RANGE} m to mark it not there`;
  // Counts and who reported it are only shown to admins.
  function adminBox(a) {
    if (!isAdmin()) return '';
    return `<div class="admin-box"><div class="admin-head">${icon('shield')} Admin</div>
      <small>${TYPES[a.type].notThereOnly ? '' : `Still there ${a.stillThere} · `}Not there ${a.notThere}${a.permanent ? '' : '/' + REMOVE_AFTER} · by ${a.by === userId ? 'you' : esc(a.byName || 'someone')}</small>
      <div class="row">
        <button data-admin="perm" data-id="${esc(a.id)}">${a.permanent ? 'Undo permanent' : 'Make permanent'}</button>
        <button data-admin="block" data-id="${esc(a.id)}">${a.block ? 'Unblock routes' : 'Block routes'}</button>
        <button data-admin="delete" data-id="${esc(a.id)}" class="danger">Delete</button>
      </div></div>`;
  }
  function responseButtons(a) {
    if (a.by === userId) return '<p class="mine">You reported this</p>';
    const mine = a.responders[userId], far = !mine && !isClose(a);
    return `<div class="row">${choices(a).map(k => mine
      ? `<button class="used" disabled aria-pressed="${mine === k}">${mine === k ? '✓ ' : ''}${RESPONSES[k]}</button>`
      : `<button data-respond="${k}" data-id="${esc(a.id)}" data-label="${RESPONSES[k]}"${k === 'notThere' && far ? ' disabled class="far"' : ''}>${icon(k)} ${RESPONSES[k]}</button>`).join('')}</div>
      ${far && choices(a).includes('notThere') ? `<small class="far-hint">${FAR_HINT}</small>` : ''}`;
  }
  function popupHtml(a) {
    return `<div class="pop">${bubble(a.type)}<div><b>${esc(label(a))}</b>
      ${a.note ? `<p>${esc(a.note)}</p>` : ''}
      ${a.photo ? `<img class="photo" src="${esc(a.photo)}" alt="Photo of the ${esc(label(a).toLowerCase())}">` : ''}
      <small>Reported ${ago(a.created)}</small>
      ${responseButtons(a)}${adminBox(a)}</div></div>`;
  }
  function refreshCard(id) {
    const a = state.alerts.find(x => x.id === id), m = markers[id];
    if (!a || !m) return;
    m.getPopup().setHTML(popupHtml(a));
    m.getPopup().getElement()?.querySelector('.maplibregl-popup-content')?.classList.add('still');   // no slide-up replay
  }

  // One response per user per report. Three different users pressing "Not there" removes it;
  // "Still there" keeps it from expiring. You must be within NOT_THERE_RANGE to say "Not there".
  function respond(id, kind, user = userId) {
    const a = state.alerts.find(x => x.id === id);
    if (!a || a.by === user || a.responders[user] || !choices(a).includes(kind)) return false;
    if (user === userId && kind === 'notThere' && !isClose(a)) { toast(FAR_HINT); return false; }
    a.responders[user] = kind; a[kind]++;
    if (kind === 'stillThere') a.lastStillThere = Date.now();
    if (user === userId) state.votes[id] = kind;
    const gone = !a.permanent && a.notThere >= REMOVE_AFTER;
    if (gone) { state.alerts = state.alerts.filter(x => x !== a); removePin(id); }
    else refreshCard(id);
    save(); renderAlerts(); renderProfile();
    if (user === userId) toast(gone ? 'Thanks! Report removed' : kind === 'stillThere' ? 'Thanks! Report confirmed' : 'Thanks for letting us know');
    return true;
  }
  // Pressed: a quick tick on the button, then it shows as used.
  function tick(btn, done) {
    btn.closest('.row, .banner-actions')?.querySelectorAll('button').forEach(b => (b.disabled = true));
    btn.classList.add('used');
    btn.innerHTML = '<span class="tick" aria-hidden="true">✓</span> ' + esc(btn.dataset.label);
    setTimeout(done, 280);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-respond]');
    if (b && !b.disabled) tick(b, () => respond(b.dataset.id, b.dataset.respond));
    const ad = e.target.closest('[data-admin]');
    if (ad && isAdmin()) adminAction(ad.dataset.id, ad.dataset.admin, ad);
  });

  // ---------- Admin ----------
  function adminAction(id, what, btn) {
    const a = state.alerts.find(x => x.id === id); if (!a) return;
    if (what === 'delete') {
      if (btn && !btn.classList.contains('armed')) { btn.classList.add('armed'); btn.textContent = 'Tap to confirm'; return; }
      state.alerts = state.alerts.filter(x => x !== a); removePin(id); toast('Report deleted');
    } else if (what === 'perm') {
      a.permanent = !a.permanent; a.lastStillThere = Date.now();
      markers[id]?.getElement().classList.toggle('perm', a.permanent);
      toast(a.permanent ? "Permanent: it won't expire or be voted off" : 'Back to normal: it can expire or be voted off');
      refreshCard(id);
    } else if (what === 'block') {
      a.block = !a.block;
      markers[id]?.getElement().classList.toggle('barrier', pinBarrier(a));
      markers[id]?.getElement().classList.remove('faded');
      toast(a.block ? 'Directions will always go around this' : 'Directions can go past this again');
      refreshCard(id);
    }
    save(); renderAlerts();
  }
  function adminUi() {
    $('admin-pill').hidden = !isAdmin() || !!nav;
    $('report-admin').hidden = !isAdmin();
    $('p-admin').checked = isAdmin();
  }
  $('p-admin').addEventListener('change', e => {
    state.profile.admin = e.target.checked; save(); adminUi(); drawMap();
    toast(e.target.checked ? 'Admin mode on' : 'Admin mode off. You see what everyone else sees.');
  });
  $('admin-pill').addEventListener('click', () => showTab('profile'));

  // ---------- You: the GPS arrow ----------
  const meEl = document.createElement('div');
  meEl.className = 'me';
  meEl.innerHTML = '<svg viewBox="0 0 48 48"><path d="M24 4 40 42 24 34 8 42Z" fill="#0a5cff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/></svg>';
  const me = new maplibregl.Marker({ element: meEl, rotationAlignment: 'map', pitchAlignment: 'map' });
  let meShown = false, myPos = null, heading = null, course = null, speed = 0, lastFix = null, follow = false, compass = null;

  // Smooth motion. GPS gives a new position about once a second and the compass jitters,
  // so every screen frame the arrow glides from where it is towards the newest position and
  // turns the short way round towards the newest heading. When following, the map moves with it.
  const view = { pos: null, from: null, to: null, t0: 0, dur: 1, rot: null };
  let easingUntil = 0, lastFrame = performance.now();
  // Walking or rolling: the phone's compass shows where you face. Faster (bike): direction of travel.
  const targetHeading = () => (compass == null || speed > 2.5 ? course : compass) ?? compass;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(100, now - lastFrame); lastFrame = now;
    if (!view.to) return;
    const k = Math.min(1, (now - view.t0) / view.dur);
    const pos = [view.from[0] + (view.to[0] - view.from[0]) * k, view.from[1] + (view.to[1] - view.from[1]) * k];
    const want = heading = targetHeading();
    let turned = false;
    if (want != null) {
      if (view.rot == null) view.rot = want;
      const diff = ((want - view.rot + 540) % 360) - 180;
      if (Math.abs(diff) > 0.3) { view.rot = (view.rot + diff * (1 - Math.exp(-dt / 110)) + 360) % 360; turned = true; }
    }
    const moved = !view.pos || pos[0] !== view.pos[0] || pos[1] !== view.pos[1];
    view.pos = pos;
    if (!moved && !turned) return;
    me.setLngLat(ll(pos)).setRotation(view.rot ?? 0);
    if (follow && now > easingUntil) map.jumpTo({ center: ll(pos), bearing: view.rot ?? map.getBearing() });
  }
  requestAnimationFrame(frame);

  // Swoop to the follow view (zoom, tilt, arrow low on screen); after that, frame() keeps up.
  function camera(instant) {
    if (!myPos) return;
    const three = state.profile.view === '3d', h = map.getContainer().clientHeight, d = instant ? 0 : 600;
    map.easeTo({
      center: ll(view.pos || myPos), bearing: view.rot ?? heading ?? map.getBearing(), pitch: three ? 60 : 0, zoom: three ? 17.6 : 17,
      padding: { top: three ? h * 0.38 : h * 0.15, bottom: 0, left: 0, right: 0 }, duration: d,
    });
    easingUntil = performance.now() + d + 30;
  }
  function setFollow(on) {
    follow = on; $('btn-locate').classList.toggle('off', !on && !!myPos);
    if (on) camera();
  }
  map.on('dragstart', e => { if (e.originalEvent) setFollow(false); });
  map.on('rotatestart', e => { if (e.originalEvent) setFollow(false); });

  // Phone compass.
  function startCompass() {
    const D = window.DeviceOrientationEvent;
    if (!D || startCompass.on) return;
    const on = () => { startCompass.on = true; addEventListener('deviceorientationabsolute', onTurn, true); addEventListener('deviceorientation', onTurn, true); };
    if (typeof D.requestPermission === 'function') D.requestPermission().then(r => r === 'granted' && on()).catch(() => {});
    else on();
  }
  function onTurn(e) {
    let h = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
    if (h == null) return;
    h += screen.orientation?.angle || 0;   // phone turned sideways
    compass = (h + 360) % 360;
  }

  function onPosition(lat, lng, accuracy = 10, gpsHeading = null, gpsSpeed = null) {
    const p = [lat, lng], now = performance.now();
    speed = gpsSpeed ?? (lastFix ? metres(lastFix.p, p) / Math.max(0.5, (Date.now() - lastFix.t) / 1000) : 0);
    if (gpsHeading != null && !isNaN(gpsHeading) && speed > 0.6) course = gpsHeading;
    else if (lastFix && metres(lastFix.p, p) > 5) course = bearing(lastFix.p, p);
    if (!lastFix || metres(lastFix.p, p) > 5) lastFix = { p, t: Date.now() };
    heading = targetHeading();

    // Glide there over about the time since the last position (a big jump just snaps).
    const far = !view.pos || metres(view.pos, p) > 300;
    view.from = far ? p : view.pos; view.to = p;
    view.dur = far ? 1 : Math.min(1500, Math.max(120, now - view.t0)); view.t0 = now;
    if (!meShown) { me.setLngLat(ll(p)).addTo(map); meShown = true; }
    const first = !myPos;
    myPos = p;
    if (first && landed && !nav) setFollow(true);   // location arrived after the fly-in: glide to it
    trackKm(p, accuracy, speed);
    if (nav) navUpdate(p);
    checkAhead(p);
    refreshNearButtons();
  }

  let watchId = null, gpsWarned = false;
  function watchGps() {
    if (watchId !== null || !navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(
      pos => { if (!sim) onPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, pos.coords.heading, pos.coords.speed); },
      err => {   // only a refusal stops us; a slow or lost signal just waits for the next fix
        if (err.code !== 1) return;
        navigator.geolocation.clearWatch(watchId); watchId = null;
        if (!gpsWarned) { gpsWarned = true; toast('Location is off. Turn it on for directions and reports, or try Simulate in Profile.'); }
      },
      { enableHighAccuracy: true, maximumAge: 1000 });
  }
  $('btn-locate').addEventListener('click', () => {
    startCompass(); watchGps();
    if (myPos) setFollow(true); else toast('Finding you...');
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
    $('banner-bubble').innerHTML = icon(t.icon);
    $('banner-title').textContent = inside ? `You're in a ${label(a).toLowerCase()}` : `${label(a)} · ${fmtDist(d)} ahead`;
    // Same buttons as the report itself.
    const canRespond = a.by !== userId && !a.responders[userId];
    $('banner-yes').hidden = !canRespond || !choices(a).includes('stillThere'); $('banner-no').hidden = !canRespond;
    for (const [id, k] of [['banner-yes', 'stillThere'], ['banner-no', 'notThere']]) {
      const b = $(id); b.classList.remove('used'); b.disabled = false;
      b.dataset.kind = k; b.dataset.label = RESPONSES[k]; b.innerHTML = icon(k) + ' ' + RESPONSES[k];
    }
    refreshNearButtons();
    $('banner-sub').textContent = a.note || 'Reported ' + ago(a.created);
    $('banner').classList.toggle('barrier', pinBarrier(a));
    reveal($('banner'), true);
    clearTimeout(bannerTimer); bannerTimer = setTimeout(() => reveal($('banner'), false), 15000);
    try { navigator.vibrate?.([120, 80, 120]); } catch (e) {}
    say(inside ? `Heads up! You're in a ${label(a)}.` : `Heads up! ${label(a)}, ${fmtDist(d).replace(' m', ' metres').replace(' km', ' kilometres')} ahead.`);
  }
  // "Not there" only unlocks within NOT_THERE_RANGE of the report: keep the banner and open card up to date.
  function refreshNearButtons() {
    if (bannerAlert && !$('banner').hidden && !$('banner-no').classList.contains('used')) {
      const far = !isClose(bannerAlert) && !$('banner-no').hidden;
      $('banner-no').disabled = far; $('banner-no').classList.toggle('far', far);
      $('banner-hint').textContent = FAR_HINT; $('banner-hint').hidden = !far;
    }
    if (openCard) {
      const a = state.alerts.find(x => x.id === openCard.id);
      if (a && isClose(a) !== openCard.close) { openCard.close = isClose(a); refreshCard(a.id); }
    }
  }
  for (const id of ['banner-yes', 'banner-no']) $(id).addEventListener('click', e => {
    const b = e.currentTarget, a = bannerAlert;
    if (!a || b.disabled) return;
    tick(b, () => { respond(a.id, b.dataset.kind); setTimeout(() => reveal($('banner'), false), 250); });
  });

  // ---------- Distance ----------
  // Counted quietly whenever the app has your location. No trips to start or finish.
  let kmLast = null, sim = null;   // sim: a pretend walk is running (see simulate)
  function trackKm(p, accuracy, spd) {
    if (sim || accuracy > 35) return;                          // pretend walks and poor GPS fixes don't count
    if (spd != null && spd > 9) { kmLast = null; return; }     // faster than a bike: probably in a car or train
    const step = kmLast ? metres(kmLast, p) : 0;
    if (!kmLast || step > 500) { kmLast = p; return; }
    if (step < 8) return;                                      // GPS jitter while standing still
    state.km[state.profile.mode] += step / 1000; kmLast = p;
    if (Date.now() - (trackKm.saved || 0) > 15000) { trackKm.saved = Date.now(); save(); if (tab === 'profile') renderProfile(); }
  }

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
      if (i >= pts.length) { stopSim(); if (nav) arrive(); return; }
      onPosition(pts[i][0], pts[i][1], 5, null, 1.4); i++;
    }, 160);
  }
  function stopSim() { if (sim) { clearInterval(sim); sim = null; } }
  $('btn-sim').addEventListener('click', () => {
    if (nav) endNav();
    showTab('map'); lastFix = null; warned.clear(); lastDist.clear();
    simulate(SIM_ROUTE); setFollow(true);
  });

  // ---------- Search ----------
  let searchTimer, searchSeq = 0;
  const near = () => myPos || [map.getCenter().lat, map.getCenter().lng];
  function showResults(list, note) {
    if (!list.length && !note) return reveal($('results'), false);   // keep the old rows while it slides away
    $('results').innerHTML = (note ? `<li class="note">${esc(note)}</li>` : '') + list.map((r, i) =>
      `<li><button type="button" data-r="${i}"><b>${esc(r.name)}</b><span>${esc(r.detail)}</span></button></li>`).join('');
    reveal($('results'), true);
    showResults.list = list;
  }
  async function search(q, pressed) {
    const seq = ++searchSeq;
    let res = [];
    try { res = await Geo.photon(q, near()); } catch (e) {}
    if (!res.length && pressed) { try { res = await Geo.nominatim(q, near()); } catch (e) {} }
    if (seq !== searchSeq) return;
    if (res.length) showResults(res);
    else showResults([], pressed ? "Couldn't find that. Try adding the suburb." : 'Press search to look it up');
  }
  // "Where to?" in other languages, gently cycling while the box is empty.
  // "Where to?" in the world's most spoken languages. English stays up longer.
  const WHERE = ['Where to?', '去哪里？', 'कहाँ जाना है?', '¿A dónde vas?', 'Où allez-vous ?', 'إلى أين؟', 'কোথায় যাবেন?', 'Para onde?', 'Куда едем?'];
  let wi = 0;
  (function cycle() {
    setTimeout(() => {
      const ph = $('q-ph');
      if (!$('q').value && document.activeElement !== $('q') && !document.hidden) {
        ph.classList.add('out');
        setTimeout(() => { wi = (wi + 1) % WHERE.length; ph.textContent = WHERE[wi]; ph.classList.remove('out'); }, 300);
      }
      cycle();
    }, wi === 0 ? 6000 : 3000);
  })();
  const showRecent = () => showResults(state.recent, state.recent.length ? 'Recent places' : null);
  $('q').addEventListener('focus', () => { if (!$('q').value.trim()) showRecent(); });
  // Tapping anywhere else (map, buttons) closes the list.
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#search')) { showResults([]); if (document.activeElement === $('q')) $('q').blur(); } });
  $('q').addEventListener('keydown', e => { if (e.key === 'Escape') { showResults([]); $('q').blur(); } });
  $('q').addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = $('q').value.trim();
    $('q-ph').hidden = !!$('q').value;
    if (!q) return showRecent();
    if (q.length < 3) return showResults([]);
    searchTimer = setTimeout(() => search(q, false), 450);
  });
  $('search').addEventListener('submit', e => { e.preventDefault(); const q = $('q').value.trim(); if (q) { clearTimeout(searchTimer); search(q, true); } });
  $('results').addEventListener('click', e => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    const r = showResults.list[+b.dataset.r];
    showResults([]); $('q').value = r.name; $('q-ph').hidden = true; $('q').blur();
    state.recent = [r].concat(state.recent.filter(x => x.name !== r.name || x.lat !== r.lat)).slice(0, 5); save();
    planTo(r);
  });

  // ---------- Route preview ----------
  let plan = null, dest = null;
  function drawRoute() { setData('route', plan ? lineFeature(plan.line) : empty); }

  async function planTo(r, from) {
    dest = r;
    if (nav) endNav();
    showTab('map'); reveal($('sheet-route'), true);
    $('route-title').textContent = r.name;
    $('route-sum').textContent = 'Finding the best way...';
    $('route-alerts').innerHTML = ''; $('route-go').disabled = $('route-sim').disabled = true;
    from = from || myPos;
    if (!from) { from = near(); toast('Starting from the map centre. Turn on location to start from you.'); }
    const mode = state.profile.mode;
    // Route around reported barriers that matter for how you travel.
    const avoid = live().filter(a => blocks(a, mode) && metres(at(a), from) > 40 && metres(at(a), [r.lat, r.lng]) > 40).map(at);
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
    if (plan.avoided) notes.push(`Avoiding ${plan.avoided} reported barrier${plan.avoided > 1 ? 's' : ''}`);
    if (plan.couldntAvoid) notes.push("Couldn't find a way around every barrier");
    if (plan.basic) notes.push('Backup directions: may not suit wheelchairs');
    $('route-sum').textContent = `${MODES[mode].label} · ${fmtDist(plan.total)} · about ${mins} min` + (notes.length ? ' · ' + notes.join(' · ') : '');
    const hits = live().filter(a => plan.onRoute.has(a.id)).sort((x, y) => plan.onRoute.get(x.id) - plan.onRoute.get(y.id));
    $('route-alerts').innerHTML = hits.length ? hits.map(a => `<li>${bubble(a.type)}<div><b>${esc(label(a))}</b><small>${fmtDist(plan.onRoute.get(a.id))} into the route</small></div></li>`).join('')
      : '<li class="empty">No alerts on this route</li>';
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
  function cancelRoute() { plan = null; dest = null; drawRoute(); reveal($('sheet-route'), false); }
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
    reveal($('sheet-route'), false); $('search').hidden = true;
    $('turn').hidden = false; $('navbar').hidden = false;
    document.querySelector('.fabs').classList.add('up'); adminUi();
    if (simulated) { stopSim(); lastFix = null; onPosition(plan.line[0][0], plan.line[0][1], 5); }
    warned.clear(); lastDist.clear(); setFollow(true);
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
    $('turn-arrow').innerHTML = ICON.turn(s.arrow);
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
    toast('Finding a new way...'); say('Re-routing');
    const mode = state.profile.mode;
    const avoid = live().filter(a => blocks(a, mode) && metres(at(a), p) > 40 && metres(at(a), [dest.lat, dest.lng]) > 40).map(at);
    try {
      const np = await Geo.route(p, [dest.lat, dest.lng], mode, avoid);
      if (!nav) return;
      markOnRoute(np); plan = np; nav.plan = np; nav.seg = 0; nav.spoke = new Set(); drawRoute();
    } catch (e) { toast("Couldn't get new directions. Keep going or try again."); }
  }
  function arrive() {
    if (!nav) return;
    if (!nav.simulated) { state.profile.routes = (state.profile.routes || 0) + 1; save(); }
    say("You've arrived. Nice one!");
    toast("You've arrived!");
    endNav();
  }
  function endNav() {
    nav = null; plan = null;
    stopSim();
    $('turn').hidden = true; $('navbar').hidden = true; $('search').hidden = false;
    document.querySelector('.fabs').classList.remove('up'); adminUi();
    $('q').value = ''; $('q-ph').hidden = false;
    drawRoute();
    setFollow(false);
    map.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 800 });
  }
  $('nav-end').addEventListener('click', endNav);

  // ---------- Reporting ----------
  // draft: something was chosen and the sheet was closed without Cancel; it comes back as it was.
  // where: 'here' (your GPS position) or 'pick' (admin: a spot tapped on the map, pickAt).
  let reporting = false, draft = false, picking = false, chosen = null, chosenSub = null, photo = null, where = 'here', pickAt = null, pickMarker = null;
  $('type-grid').innerHTML = Object.entries(TYPES).map(([k, t]) => `<button data-type="${k}" id="type-${k}">${bubble(k)}<span>${t.label}</span></button>`).join('');
  function canSend() { $('report-send').disabled = !chosen || (!!TYPES[chosen].subtypes && !chosenSub) || !(where === 'pick' ? pickAt : myPos); }
  $('type-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    chosen = b.dataset.type; chosenSub = null; draft = true;
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.toggle('on', x === b));
    // Second step (Footpath blocked): Hazard, Cars or Roadworks.
    const subs = TYPES[chosen].subtypes;
    $('sub-grid').innerHTML = subs ? Object.entries(subs).map(([k, st]) =>
      `<button data-sub="${k}" id="sub-${k}"><div class="bubble" style="--bg:${TYPES[chosen].bg}">${icon(st.icon)}</div><span>${st.label}</span></button>`).join('') : '';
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
  function resetReport() {
    draft = false; chosen = null; chosenSub = null; photo = null; pickAt = null; where = 'here';
    pickMarker?.remove(); pickMarker = null;
    $('report-note').value = ''; $('report-photo').value = ''; $('photo-preview').hidden = true;
    $('sub-step').hidden = true; $('photo-step').hidden = true; $('r-perm').checked = $('r-block').checked = false;
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.remove('on'));
  }
  function startReport() {
    if (tab !== 'map') showTab('map');
    // Reports go exactly where you're standing, so we need your location (admins can pick a spot instead).
    if (!myPos && !isAdmin()) { watchGps(); return toast('Turn on location to report. Reports go exactly where you are.'); }
    if (!draft) resetReport();
    if (!isAdmin() || !myPos && !pickAt) where = isAdmin() ? 'pick' : 'here';
    reporting = true; setWhere(where);
    reveal($('sheet-report'), true);
  }
  // keep: closed by tapping away, so it stays as a draft. Otherwise (Cancel, posted) it's cleared.
  function endReport(keep) {
    if (!reporting) return;
    reporting = false; stopPick();
    reveal($('sheet-report'), false);
    if (!keep) resetReport(); else if (draft) toast('Kept as a draft. Tap Report to finish it.');
  }
  function setWhere(w) {
    where = w;
    document.querySelectorAll('#where button').forEach(b => b.setAttribute('aria-pressed', b.dataset.where === w));
    pickMarker?.getElement().classList.toggle('faded', w !== 'pick');
    $('report-hint').textContent = w === 'here' ? "Your report goes exactly where you're standing."
      : pickAt ? 'It goes where you tapped on the map (the pink pin).' : 'Tap "Pick on the map", then tap where it goes.';
    canSend();
  }
  // Admin: hide the sheet, tap the map, and the sheet comes back.
  function startPick() {
    picking = true; reveal($('sheet-report'), false); reveal($('pick-bar'), true);
  }
  function stopPick() { if (picking) { picking = false; reveal($('pick-bar'), false); } }
  function placePick(p) {
    pickAt = p; stopPick();
    if (!pickMarker) { const el = document.createElement('div'); el.className = 'pick-pin'; pickMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }); }
    pickMarker.setLngLat(ll(p)).addTo(map);
    setWhere('pick'); reveal($('sheet-report'), true);
  }
  $('where').addEventListener('click', e => {
    const b = e.target.closest('[data-where]'); if (!b) return;
    if (b.dataset.where === 'pick') startPick(); else if (myPos) setWhere('here'); else toast('Turn on location to use where you are');
  });
  $('pick-cancel').addEventListener('click', () => { stopPick(); setWhere(pickAt ? 'pick' : myPos ? 'here' : 'pick'); reveal($('sheet-report'), true); });
  $('btn-report').addEventListener('click', () => (reporting ? endReport(true) : startReport()));
  $('report-cancel').addEventListener('click', () => endReport(false));

  // Tapping the map closes whatever is open: a report (kept as a draft), Alerts or Profile.
  map.on('click', e => {
    if (e.originalEvent?.target?.closest?.('.maplibregl-popup, .maplibregl-marker')) return;
    if (picking) return placePick([e.lngLat.lat, e.lngLat.lng]);
    if (reporting) endReport(true);
    if (tab !== 'map') showTab('map');
  });
  $('report-send').addEventListener('click', () => {
    const p = where === 'pick' ? pickAt : myPos;
    if ($('report-send').disabled || !p) return;
    const now = Date.now();
    const a = {
      id: 'a' + now.toString(36) + Math.random().toString(36).slice(2, 6), type: chosen, sub: chosenSub,
      note: $('report-note').value.trim().slice(0, 280), lat: p[0], lng: p[1], created: now, lastStillThere: now,
      by: userId, byName: state.profile.name || 'Someone', stillThere: 0, notThere: 0, responders: {}, source: 'user',
    };
    if (photo && TYPES[chosen].photo) a.photo = photo;
    if (isAdmin()) { if ($('r-perm').checked) a.permanent = true; if ($('r-block').checked) a.block = true; }
    state.alerts.push(a); state.profile.reports++;
    warned.set(a.id, now);
    try { save(); } catch (e) {}
    endReport(false); drawMap(a.id); renderProfile();
    showSuccess();
    toast('Report posted. Thanks for looking out for everyone!');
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
    if (reporting) endReport(true);
    stopPick();
    tab = name;
    document.querySelectorAll('#tabs button').forEach(b => b.toggleAttribute('aria-current', b.dataset.tab === name));
    reveal($('sheet-alerts'), name === 'alerts');
    reveal($('sheet-profile'), name === 'profile');
    if (name !== 'map') reveal($('sheet-route'), false); else if (plan && !nav) reveal($('sheet-route'), true);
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
      : '<li class="empty">Nothing reported nearby. Lovely!</li>';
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
  document.querySelectorAll('#modes button').forEach(b => b.addEventListener('click', () => { setMode(b.dataset.mode); toast(`${MODES[b.dataset.mode].label} mode`); }));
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
    const p = state.profile, by = state.km;
    const total = Object.values(by).reduce((s, k) => s + k, 0);
    const max = Math.max(...Object.values(by), 0.001), checked = p.checkedBefore + Object.keys(state.votes).length;
    $('p-name').value = p.name; $('p-voice').checked = p.voice; $('p-warn').value = String(p.warn);
    $('s-km').textContent = total.toFixed(1);
    $('mode-bars').innerHTML = Object.entries(MODES).map(([k, m]) => `
      <div class="bar"><span>${icon(m.icon)} ${m.label}</span><div><i style="width:${(by[k] / max) * 100}%"></i></div><b>${by[k].toFixed(1)} km</b></div>`).join('');
    $('s-routes').textContent = p.routes || 0; $('s-reports').textContent = p.reports; $('s-votes').textContent = checked;
    const badges = [
      ['steps', 'First steps', 'Travel 1 km', total >= 1],
      ['compass', 'Navigator', 'Finish a guided route', (p.routes || 0) >= 1],
      ['ten', '10 km club', 'Travel 10 km in total', total >= 10],
      ['hundred', 'Century', 'Travel 100 km in total', total >= 100],
      ['binoculars', 'Lookout', 'Post your first report', p.reports >= 1],
      ['star', 'Community hero', 'Post 10 reports', p.reports >= 10],
      ['stillThere', 'Fact checker', 'Respond to 5 reports', checked >= 5],
    ];
    $('badges').innerHTML = badges.map(([e, n, d, got]) => `<li class="${got ? 'got' : ''}">${icon(e)}<b>${n}</b><span>${d}</span></li>`).join('');
  }

  let resetArmed = false;
  $('btn-reset').addEventListener('click', e => {
    if (!resetArmed) { resetArmed = true; e.target.textContent = 'Tap again to erase'; setTimeout(() => { resetArmed = false; e.target.textContent = 'Reset all data'; }, 3000); return; }
    try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch (err) {}
    location.reload();
  });

  // ---------- Start ----------
  state.alerts = state.alerts.filter(isLive); save();
  document.querySelectorAll('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', `<span>${icon(el.dataset.icon)}</span>`));
  $('q-go').innerHTML = icon('search'); $('btn-locate').innerHTML = icon('locate');
  setMode(state.profile.mode); setView(state.profile.view); renderProfile(); adminUi();
  watchGps();

  // Hooks for automated tests.
  window.HeadsUp = { onPosition, state, planTo, respond, adminAction, get nav() { return nav; }, get myPos() { return myPos; }, me, map };
}
