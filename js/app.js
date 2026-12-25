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
  state.profile = Object.assign({ mode: 'walk', voice: true, reports: 0, view: '3d', theme: 'dark', north: false, spots: true, checkedBefore: 0, admin: true }, state.profile);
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
  for (const a of state.alerts) delete a.photo;   // reports no longer have photos
  state.cleared = state.cleared || [];   // access spots an admin has said are fine
  state.alerts = state.alerts.filter(a => TYPES[a.type]);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };

  // ---------- Small helpers ----------
  // Types with "Fixed" expire after STALE_DAYS without a "Still there"; "Not there" types stay until removed.
  // Admin: permanent reports never expire; reports that block routes matter to everyone.
  const isAdmin = () => !!state.profile.admin;
  const isLive = a => a.permanent || TYPES[a.type].notThereOnly || (a.lastStillThere || a.created) + STALE_DAYS * 864e5 > Date.now();
  const live = () => state.alerts.filter(isLive);
  // Hidden reports aren't on the map or in lists (except for admins); they only pop up when you're near.
  const visible = () => live().filter(a => !a.hidden || isAdmin());
  const label = a => a.title || TYPES[a.type].label + (a.sub && TYPES[a.type].subtypes ? ' · ' + TYPES[a.type].subtypes[a.sub].label : '');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const affects = (a, mode = state.profile.mode) => (a.modes || TYPES[a.type].modes).includes(mode);
  const blocks = (a, mode = state.profile.mode) => affects(a, mode) && !!(a.block || TYPES[a.type].barrier);
  const at = a => [a.lat, a.lng];
  const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const fmtDist = m => m < 1000 ? (m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km';
  const picture = name => ICON.has(name) ? icon(name) : `<span class="emo">${esc(name)}</span>`;   // one of our icons, or an emoji
  const bubble = a => `<div class="bubble" style="--bg:${TYPES[a.type].bg}">${picture(a.icon || TYPES[a.type].icon)}</div>`;

  // Show or hide with an animation: hiding plays the element's .closing animation first.
  function reveal(el, on) {
    clearTimeout(el.closeTimer);
    if (on) { el.classList.remove('closing'); el.hidden = false; return; }
    if (el.hidden) return;
    el.classList.add('closing');
    el.closeTimer = setTimeout(() => { el.hidden = true; el.classList.remove('closing'); }, reduced() ? 170 : 250);
  }
  // Only for problems you need to do something about (location off, no connection). Everything else
  // is shown by the thing you pressed.
  let problemTimer;
  function problem(msg) {
    const t = $('problem'); t.textContent = msg; reveal(t, true);
    clearTimeout(problemTimer); problemTimer = setTimeout(() => reveal(t, false), 5000);
  }
  function say(text) {
    if (!nav || !state.profile.voice || !('speechSynthesis' in window)) return;
    try { const u = new SpeechSynthesisUtterance(text); u.lang = 'en-AU'; speechSynthesis.speak(u); } catch (e) {}
  }

  // ---------- Map ----------
  const darkPhone = matchMedia('(prefers-color-scheme: dark)');
  const theme = () => state.profile.theme === 'auto' ? (darkPhone.matches ? 'dark' : 'light') : state.profile.theme;
  document.documentElement.dataset.theme = theme();
  const map = new maplibregl.Map({
    container: 'map', style: MapStyle.build(theme()),
    center: ll(DEFAULT_CENTRE), zoom: 3.2, attributionControl: false, maxPitch: 85,   // starts up in the sky
  });
  // Map credits (required by OpenStreetMap) sit bottom left, clear of the buttons.
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  // Start folded into the small (i) button; tap it to read the credits.
  const foldCredits = () => { const c = document.querySelector('.maplibregl-ctrl-attrib'); if (c) { c.classList.remove('maplibregl-compact-show'); c.removeAttribute('open'); } };
  map.once('load', foldCredits); map.once('idle', foldCredits);
  let gotTiles = false, fellBack = false;
  // Loading screen: the footpath draws in (and loops while we wait), then we fly down
  // from the sky to your live arrow.
  const loadStart = Date.now();
  let mapReady = false, started = false, loaded = false, landed = false;
  function doneLoading() { mapReady = true; enter(); }
  function begin() { started = true; $('start').hidden = true; enter(); }   // compass sorted out, see openCompass
  function enter() {
    if (!mapReady || !started || loaded) return;
    loaded = true;
    setTimeout(() => { $('loading').classList.add('gone'); setTimeout(flyIn, 250); }, Math.max(0, 1500 - (Date.now() - loadStart)));
  }
  map.once('idle', doneLoading);
  setTimeout(doneLoading, 12000);
  function flyIn() {
    const three = state.profile.view !== '2d', target = myPos || DEFAULT_CENTRE;
    const done = () => { landed = true; if (myPos && !lookedAround) setFollow(true); };
    if (reduced()) { map.jumpTo({ center: ll(target), zoom: 16 }); return done(); }
    map.flyTo({ center: ll(target), zoom: myPos ? (three ? 17.6 : 17) : 15.5, pitch: myPos && three ? 60 : 0, bearing: myPos && !state.profile.north ? heading ?? 0 : 0,
      duration: 2600, curve: 1.6, essential: true });
    map.once('moveend', done);
  }
  map.on('sourcedata', e => { if (e.sourceId === 'openmaptiles' && e.tile) gotTiles = true; });
  map.on('error', () => {
    if (!fellBack && !gotTiles) { fellBack = true; doneLoading(); problem("The street map isn't loading. Check your connection."); }
  });
  const empty = { type: 'FeatureCollection', features: [] };
  map.on('style.load', () => {
    for (const id of ['zones', 'route', 'spots', 'glow']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty });
    map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': '#8b6cff', 'fill-opacity': 0.12 } });
    map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': '#8b6cff', 'line-width': 2, 'line-dasharray': [2, 2] } });
    // The route goes over the streets and buildings (so it's never cut off) but under the names.
    const c = MapStyle.COLOURS[theme()], round = { 'line-cap': 'round', 'line-join': 'round' };
    const w = extra => ['interpolate', ['exponential', 2], ['zoom'], 12, 5 + extra, 17, 8 + extra, 21, 60 + extra * 5];
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.routeEdge, 'line-width': w(4) } }, 'border');
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.route, 'line-width': w(0) } }, 'border');
    // Places that may be hard to get through. Solid red = the map data says so, dashed amber = our guess.
    // Admins see them all; everyone sees the one they're coming up to, softly pulsing (the glow layers).
    const red = '#ff4d5e', amber = '#ffb020', line = ['==', ['geometry-type'], 'LineString'], sure = ['==', ['get', 'sure'], true];
    const sw = ['interpolate', ['linear'], ['zoom'], 14, 2.5, 18, 6, 21, 14], see = ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 1];
    map.addLayer({ id: 'spots-sure', type: 'line', source: 'spots', minzoom: 14, filter: ['all', line, sure], layout: round, paint: { 'line-color': red, 'line-width': sw, 'line-opacity': see } }, 'building');
    map.addLayer({ id: 'spots-maybe', type: 'line', source: 'spots', minzoom: 14, filter: ['all', line, ['!', sure]], paint: { 'line-color': amber, 'line-width': sw, 'line-dasharray': [1.6, 1.2], 'line-opacity': see } }, 'building');
    map.addLayer({ id: 'spots-point', type: 'circle', source: 'spots', minzoom: 15, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': red, 'circle-radius': 6, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    const tint = ['case', ['get', 'sure'], red, amber], slow = { duration: reduced() ? 0 : PULSE, delay: 0 };
    map.addLayer({ id: 'glow-wide', type: 'line', source: 'glow', filter: line, layout: round, paint: { 'line-color': tint, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 12, 18, 26, 21, 120], 'line-blur': ['interpolate', ['exponential', 2], ['zoom'], 14, 6, 18, 14, 21, 60], 'line-opacity': 0.1, 'line-opacity-transition': slow } }, 'border');
    map.addLayer({ id: 'glow-line', type: 'line', source: 'glow', filter: line, layout: round, paint: { 'line-color': tint, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 3, 18, 8, 21, 40], 'line-opacity': 0.3, 'line-opacity-transition': slow } }, 'border');
    map.addLayer({ id: 'glow-point', type: 'circle', source: 'glow', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': red, 'circle-radius': 20, 'circle-blur': 0.5, 'circle-opacity': 0.2, 'circle-opacity-transition': slow } });
    // Hide clutter: park, garden and shelter symbols. (Bus and train stops stay.)
    const HIDE = ['park', 'garden', 'florist', 'shelter', 'picnic_site', 'grass', 'nature_reserve'];
    for (const id of ['poi_r1', 'poi_r7', 'poi_r20']) {
      const f = map.getLayer(id) && map.getFilter(id);
      if (f) map.setFilter(id, ['all', f, ['!', ['in', ['get', 'class'], ['literal', HIDE]]], ['!', ['in', ['get', 'subclass'], ['literal', HIDE]]]]);
    }
    drawZones(); drawRoute(); drawSpots(); drawGlow(); showBuildings();
  });
  const setData = (id, data) => map.getSource(id)?.setData(data);
  const lineFeature = pts => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map(ll) } });

  // Alert bubbles
  // MapLibre positions the marker element with transform, so animations go on the inner .pin-in.
  let markers = {}, openCard = null;
  function drawMap(dropId) {
    Object.values(markers).forEach(m => m.remove()); markers = {};
    for (const a of visible()) {
      const el = document.createElement('div');
      el.className = 'pin' + (affects(a) ? '' : ' faded') + (pinBarrier(a) ? ' barrier' : '') + (isAdmin() && a.permanent ? ' perm' : '') + (a.hidden ? ' secret' : '');
      el.innerHTML = `<div class="pin-in${a.id === dropId ? ' drop' : ''}">${bubble(a)}</div>`;
      el.title = label(a);
      el.addEventListener('click', () => { if (!nav) { setFollow(false); map.easeTo({ center: ll(at(a)), duration: 400 }); } });
      const pop = new maplibregl.Popup({ offset: 46, closeButton: false, maxWidth: '280px' }).setHTML(popupHtml(a));
      pop.on('open', () => { el.firstChild.classList.add('active'); openCard = { id: a.id, close: isClose(a) }; });
      pop.on('close', () => { el.firstChild.classList.remove('active'); if (openCard?.id === a.id) openCard = null; });
      markers[a.id] = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(ll(at(a))).setPopup(pop).addTo(map);
    }
    drawZones(); cull();
  }
  const pinBarrier = a => (!!a.block && affects(a)) || (TYPES[a.type].barrier && affects(a) && state.profile.mode === 'wheelchair');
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
    setData('zones', { type: 'FeatureCollection', features: visible().filter(a => TYPES[a.type].radius)
      .map(a => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [Geo.circle(at(a), TYPES[a.type].radius)] } })) });
  }
  // The buttons other users get on a report. kind: 'stillThere' | 'notThere'.
  const RESPONSES = { stillThere: 'Still there', notThere: 'Not there' };
  const choices = a => a.type === 'custom' ? [] : TYPES[a.type].notThereOnly ? ['notThere'] : ['stillThere', 'notThere'];
  const isClose = a => !!myPos && metres(myPos, at(a)) <= NOT_THERE_RANGE;
  const FAR_HINT = `Get within ${NOT_THERE_RANGE} m to mark it not there`;
  // Counts and who reported it are only shown to admins.
  function adminBox(a) {
    if (!isAdmin()) return '';
    return `<div class="admin-box"><div class="admin-head">${icon('shield')} Admin</div>
      ${a.hidden ? '<small><b>Hidden from the map.</b> Only pops up when someone is near.</small>' : ''}
      ${a.modes && a.modes.length < 3 ? `<small>Only for: ${a.modes.map(m => MODES[m].label.toLowerCase()).join(', ')}</small>` : ''}
      <small>${!choices(a).length ? 'By ' + (a.by === userId ? 'you' : esc(a.byName || 'someone')) : `${TYPES[a.type].notThereOnly ? '' : `Still there ${a.stillThere} · `}Not there ${a.notThere}${a.permanent ? '' : '/' + REMOVE_AFTER} · by ${a.by === userId ? 'you' : esc(a.byName || 'someone')}`}</small>
      <div class="row">
        <button data-admin="perm" data-id="${esc(a.id)}">${a.permanent ? 'Undo permanent' : 'Make permanent'}</button>
        <button data-admin="block" data-id="${esc(a.id)}">${a.block ? 'Unblock routes' : 'Block routes'}</button>
        <button data-admin="hide" data-id="${esc(a.id)}">${a.hidden ? 'Show on map' : 'Hide from map'}</button>
        <button data-admin="delete" data-id="${esc(a.id)}" class="danger">Delete</button>
      </div></div>`;
  }
  function responseButtons(a) {
    if (!choices(a).length) return '';
    if (a.by === userId) return '<p class="mine">You reported this</p>';
    const mine = a.responders[userId], far = !mine && !isClose(a);
    return `<div class="row">${choices(a).map(k => mine
      ? `<button class="used" disabled aria-pressed="${mine === k}">${mine === k ? '✓ ' : ''}${RESPONSES[k]}</button>`
      : `<button data-respond="${k}" data-id="${esc(a.id)}" data-label="${RESPONSES[k]}"${k === 'notThere' && far ? ' disabled class="far"' : ''}>${icon(k)} ${RESPONSES[k]}</button>`).join('')}</div>
      ${far && choices(a).includes('notThere') ? `<small class="far-hint">${FAR_HINT}</small>` : ''}`;
  }
  function popupHtml(a) {
    return `<div class="pop">${bubble(a)}<div><b>${esc(label(a))}</b>
      ${a.note ? `<p>${esc(a.note)}</p>` : ''}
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
    if (user === userId && kind === 'notThere' && !isClose(a)) return false;
    a.responders[user] = kind; a[kind]++;
    if (kind === 'stillThere') a.lastStillThere = Date.now();
    if (user === userId) state.votes[id] = kind;
    const gone = !a.permanent && a.notThere >= REMOVE_AFTER;
    if (gone) { state.alerts = state.alerts.filter(x => x !== a); removePin(id); }
    else refreshCard(id);
    save(); renderAlerts(); renderProfile();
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
    const sp = e.target.closest('[data-spot]');
    if (sp && isAdmin()) spotAction(sp.dataset.spot);
  });

  // ---------- Admin ----------
  function adminAction(id, what, btn) {
    const a = state.alerts.find(x => x.id === id); if (!a) return;
    if (what === 'delete') {
      if (btn && !btn.classList.contains('armed')) { btn.classList.add('armed'); btn.textContent = 'Tap to confirm'; return; }
      state.alerts = state.alerts.filter(x => x !== a); removePin(id);
    } else if (what === 'perm') {
      a.permanent = !a.permanent; a.lastStillThere = Date.now();
      markers[id]?.getElement().classList.toggle('perm', a.permanent);
      refreshCard(id);
    } else if (what === 'block') {
      a.block = !a.block;
      markers[id]?.getElement().classList.toggle('barrier', pinBarrier(a));
      refreshCard(id);
    } else if (what === 'hide') {
      a.hidden = !a.hidden;
      markers[id]?.getElement().classList.toggle('secret', a.hidden);
      refreshCard(id);
    }
    save(); renderAlerts();
  }
  function adminUi() {
    $('admin-pill').hidden = !isAdmin() || !!nav;
    $('report-admin').hidden = !isAdmin();
    $('p-admin').checked = isAdmin(); $('p-spots').checked = state.profile.spots;
    $('type-custom').hidden = !isAdmin(); $('spots-row').hidden = $('m-box').hidden = !isAdmin();
  }
  $('p-admin').addEventListener('change', e => {
    state.profile.admin = e.target.checked; save(); adminUi(); drawMap(); drawSpots(); loadSpots(); spotPop?.remove();
    if (!isAdmin()) resetReport();
  });
  $('admin-pill').addEventListener('click', () => showTab('profile'));

  // Places that may be hard to get through (see spots.js). Everyone gets alerts for them (checkSpots,
  // below); only admins see them all on the map and can tap one.
  const spotsOn = () => isAdmin() && state.profile.spots;
  const drawSpots = () => setData('spots', spotsOn() ? Spots.geojson(Spots.list(state.cleared)) : empty);
  const roughAt = {};
  let spotTimer = null, spotFailed = 0, spotPop = null, spotAt = null;
  function loadSpots() {
    // A plain delay, not "wait until the map is still": when following you the map never stops.
    if (spotTimer || map.getZoom() < 15) return;
    spotTimer = setTimeout(async () => {
      spotTimer = null;
      const slot = follow && myPos ? 'me' : 'view', c = near(slot === 'view'), was = roughAt[slot];
      // From the map first (again once you've moved on, or if it was still loading).
      if (!was || !was.whole || metres(was.c, c) > 150) {
        const whole = map.isSourceLoaded('openmaptiles');
        roughAt[slot] = { c, whole };
        Spots.fromTiles(map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' }), [c[0] - 0.006, c[1] - 0.006, c[0] + 0.006, c[1] + 0.006], slot);
        spotsChanged();
        if (!whole) map.once('idle', loadSpots);
      }
      if (Date.now() - spotFailed < 60000) return;
      try { if (await Spots.load([c[0] - 0.008, c[1] - 0.008, c[0] + 0.008, c[1] + 0.008])) spotsChanged(); }
      catch (e) { spotFailed = Date.now(); }   // keep the ones from the map; try again in a minute
    }, 900);
  }
  function spotsChanged() { drawSpots(); if (myPos) checkSpots(myPos); }
  map.on('moveend', loadSpots);
  $('p-spots').addEventListener('change', e => { state.profile.spots = e.target.checked; save(); drawSpots(); loadSpots(); });
  function openSpot(e) {
    if (!spotsOn()) return false;
    const { x, y } = e.point, r = 14;
    const f = map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: ['spots-point', 'spots-sure', 'spots-maybe'] })[0];
    if (!f) return false;
    const k = Spots.KINDS[f.properties.kind];
    // Snap onto the line, so blocking takes out exactly that stretch.
    let p = [e.lngLat.lat, e.lngLat.lng];
    if (f.geometry.type === 'Point') p = [f.geometry.coordinates[1], f.geometry.coordinates[0]];
    else p = Geo.snap((f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates]).map(l => l.map(c => [c[1], c[0]])), p);
    spotAt = { p, kind: f.properties.kind };
    setFollow(false); map.easeTo({ center: ll(p), duration: 400 });   // keeps the card on screen
    spotPop?.remove();
    spotPop = new maplibregl.Popup({ offset: 10, closeButton: false, maxWidth: '290px' }).setLngLat(ll(p)).setHTML(`<div class="pop">
      <div class="bubble" style="--bg:${k.sure ? '#ffe1e1' : '#fff0cc'}">${icon(k.icon)}</div><div><b>${k.title}</b><p>${k.why}</p>
      <small>Automatic alert. ${k.avoid.length ? `${k.avoid.map(m => ({ wheelchair: 'Wheelchairs', bike: 'bikes' })[m]).join(' and ')} are sent another way.` : 'Directions use footpaths instead where they can.'}</small>
      <div class="admin-box"><div class="admin-head">${icon('shield')} Admin</div><div class="row">
        <button data-spot="all">Block for everyone</button><button data-spot="clear">It's fine, remove it</button>
        <button data-spot="report">Write a custom report</button></div></div></div></div>`).addTo(map);
    return true;
  }
  function spotAction(what) {
    if (!spotAt) return;
    const { p, kind } = spotAt, k = Spots.KINDS[kind], title = k.title.replace('Maybe no', 'No');
    spotPop?.remove();
    if (what === 'report') return startCustom(p, title, k.icon);
    if (what === 'clear') {
      state.cleared.push({ kind, lat: p[0], lng: p[1] }); save();
      return spotsChanged();
    }
    addReport({ type: 'custom', title, icon: k.icon, note: 'Directions go around this.', modes: [...ALL],
      block: true, permanent: true, hidden: true, range: 50 }, p);
  }

  // ---------- You: the GPS arrow ----------
  const meEl = document.createElement('div');
  meEl.className = 'me';
  meEl.innerHTML = '<svg viewBox="0 0 48 48"><path d="M24 4 40 42 24 34 8 42Z" fill="#0a5cff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/></svg>';
  const me = new maplibregl.Marker({ element: meEl, rotationAlignment: 'map', pitchAlignment: 'map' });
  let meShown = false, myPos = null, heading = null, course = null, speed = 0, lastFix = null, follow = false, compass = null;
  let lookedAround = false;   // you moved the map yourself while it was still flying in

  // Smooth motion. GPS gives a new position about once a second and the compass jitters,
  // so every screen frame the arrow glides from where it is towards the newest position and
  // turns the short way round towards the newest heading. When following, the map moves with it.
  const view = { pos: null, from: null, to: null, t0: 0, dur: 1, rot: null };
  let easingUntil = 0, recentre = false, lastFrame = performance.now();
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
      if (view.rot == null) { view.rot = want; turned = true; }   // first reading: show it right away
      const diff = ((want - view.rot + 540) % 360) - 180;
      if (Math.abs(diff) > 0.3) { view.rot = (view.rot + diff * (1 - Math.exp(-dt / 110)) + 360) % 360; turned = true; }
    }
    const moved = !view.pos || pos[0] !== view.pos[0] || pos[1] !== view.pos[1];
    view.pos = pos;
    if (!moved && !turned && !recentre) return;
    me.setLngLat(ll(pos)).setRotation(view.rot ?? 0);
    // While a finger is on the map we leave it alone, so you can always drag away.
    if (follow && !held.size && now > easingUntil) {
      recentre = false;
      const b = mapBearing();
      map.jumpTo({ center: ll(state.profile.view === 'pov' ? Geo.ahead(pos, b, POV.ahead) : pos), bearing: b });
    }
  }
  requestAnimationFrame(frame);

  const mapBearing = () => state.profile.north ? 0 : view.rot ?? heading ?? map.getBearing();
  // Street-level view: the camera floats just behind you at about awning height and looks up the street.
  const POV = { back: 20, up: 6.5, ahead: 30 };   // metres
  function povCamera(pos, b) {
    const flat = (nav ? 27 : POV.back) + POV.ahead,   // a bit further back when the arrival bar is showing
      dist = Math.hypot(flat, POV.up), h = map.getContainer().clientHeight;
    return { center: ll(Geo.ahead(pos, b, POV.ahead)), bearing: b, pitch: Math.atan2(flat, POV.up) * 180 / Math.PI,
      zoom: Math.min(22, Math.log2(1.5 * h * mPerPx0(pos[0]) / dist)), padding: { top: 0, bottom: 0, left: 0, right: 0 } };   // 1.5: MapLibre's lens
  }
  const mPerPx0 = lat => 78271.517 * Math.cos(lat * Math.PI / 180);   // metres per pixel at zoom 0

  // Swoop to the follow view (zoom, tilt, arrow low on screen); after that, frame() keeps up.
  function camera() {
    if (!myPos) return;
    const v = state.profile.view, h = map.getContainer().clientHeight, d = reduced() ? 0 : 600, pos = view.pos || myPos, b = mapBearing();
    map.easeTo({ ...(v === 'pov' ? povCamera(pos, b) : {
      center: ll(pos), bearing: b, pitch: v === '3d' ? 60 : 0, zoom: v === '3d' ? 17.6 : 17,
      padding: { top: v === '3d' ? h * 0.38 : h * 0.15, bottom: 0, left: 0, right: 0 } }), duration: d });
    easingUntil = performance.now() + d + 30;
  }
  function setFollow(on) {
    follow = on; $('btn-locate').classList.toggle('off', !on && !!myPos);
    if (on) camera();
  }

  // Looking around: following redraws the map every frame, which would fight your finger. So it
  // pauses as soon as you touch the map and lets go for good once you drag.
  const held = new Map();   // fingers on the map -> where they went down
  const mapEl = map.getCanvasContainer();
  mapEl.addEventListener('pointerdown', e => held.set(e.pointerId, [e.clientX, e.clientY]), true);
  addEventListener('pointermove', e => {
    const s = held.get(e.pointerId);
    if (!s || held.size > 1 || Math.hypot(e.clientX - s[0], e.clientY - s[1]) < 6) return;
    if (!landed) lookedAround = true;
    if (follow) letGo();
  }, true);
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (held.delete(e.pointerId) && !held.size) recentre = true; }, true);
  addEventListener('blur', () => held.clear());
  mapEl.addEventListener('wheel', () => { easingUntil = performance.now() + 400; recentre = true; }, { capture: true, passive: true });
  function letGo() {
    setFollow(false);
    // Street level is too low to look around from: rise up once the drag ends.
    if (map.getPitch() > 70) map.once('dragend', () => map.once('moveend', () => { if (!follow && map.getPitch() > 70) map.easeTo({ pitch: 55, zoom: 17.6, duration: reduced() ? 0 : 500 }); }));
  }
  map.on('dragstart', e => { if (e.originalEvent && follow) letGo(); });
  map.on('rotatestart', e => { if (e.originalEvent && follow) letGo(); });
  map.on('zoomstart', e => { if (e.originalEvent && follow && state.profile.view === 'pov') letGo(); });

  // Looking along the ground, pins behind the camera would show up in the sky, so hide those (and very distant ones).
  function cull() {
    const low = map.getPitch() > 65, c = map.getCenter(), b = map.getBearing() * Math.PI / 180;
    const back = 1.5 * map.getContainer().clientHeight * mPerPx0(c.lat) / 2 ** map.getZoom() * Math.sin(map.getPitch() * Math.PI / 180);
    for (const m of [...Object.values(markers), ...(meShown ? [me] : [])]) {
      const p = m.getLngLat(), k = Math.cos(c.lat * Math.PI / 180);
      const forward = 111195 * ((p.lat - c.lat) * Math.cos(b) + (p.lng - c.lng) * k * Math.sin(b));
      m.getElement().classList.toggle('culled', low && (forward < 3 - back || forward > 350));
    }
  }
  map.on('move', cull);

  // Compass button: there only while the map is turned, or locked to north. Tap to lock or unlock.
  let compassTimer = null;
  function drawCompass() {
    const b = map.getBearing(), el = $('btn-compass'), lock = state.profile.north;
    $('needle').style.transform = `rotate(${-b}deg)`;
    if (lock || Math.abs(b) > 1) { clearTimeout(compassTimer); compassTimer = null; el.hidden = false; }
    else if (!el.hidden && !compassTimer) compassTimer = setTimeout(() => { compassTimer = null; el.hidden = !state.profile.north && Math.abs(map.getBearing()) <= 1; }, 1200);
  }
  function setNorth(on) {
    state.profile.north = on; save();
    $('btn-compass').setAttribute('aria-pressed', on);
    $('btn-compass').setAttribute('aria-label', on ? 'Locked to north. Tap to unlock' : 'Lock the map to north');
    map.dragRotate[on ? 'disable' : 'enable'](); map.touchZoomRotate[on ? 'disableRotation' : 'enableRotation']();
    map.keyboard[on ? 'disableRotation' : 'enableRotation']();
    drawCompass();
  }
  map.on('rotate', drawCompass);
  $('btn-compass').addEventListener('click', () => {
    setNorth(!state.profile.north);
    if (follow) camera(); else map.easeTo({ bearing: 0, duration: 400 });
  });

  // Phone compass. Androids send readings from the moment the app opens. iPhones only allow it after a
  // tap, and only if we start listening after they've said yes, so there the first tap anywhere does it.
  const mustAsk = () => typeof window.DeviceOrientationEvent?.requestPermission === 'function';
  const tapFirst = mustAsk() && !('ondeviceorientationabsolute' in window);   // iPhone and iPad
  let compassAt = 0, answer = null;   // when the last reading came in; what the phone said when we asked
  const compassWorks = () => Date.now() - compassAt < 3000;
  function listen() {
    for (const ev of ['deviceorientationabsolute', 'deviceorientation']) { removeEventListener(ev, onTurn, true); addEventListener(ev, onTurn, true); }
  }
  // Runs on every tap until readings arrive. Once you've answered, the phone doesn't ask again.
  function startCompass() {
    if (!mustAsk() || compassWorks()) return;
    try { DeviceOrientationEvent.requestPermission().then(r => { answer = r; if (r === 'granted') listen(); }, () => {}); } catch (e) {}
  }
  document.addEventListener('click', startCompass, true);
  // When the app opens. An iPhone that already said yes needs nothing; otherwise the loading screen
  // gets a Start button, because the phone only lets us ask from a tap.
  function openCompass() {
    if (!tapFirst) { listen(); return begin(); }
    let waiting = true;
    const showStart = () => { if (waiting) { waiting = false; $('start').hidden = false; } };
    setTimeout(showStart, 800);
    DeviceOrientationEvent.requestPermission().then(r => {
      answer = r; if (r === 'granted') listen();
      waiting = false; begin();
    }, showStart);
  }
  $('start').addEventListener('click', () => {
    $('start').disabled = true;
    setTimeout(begin, 20000);   // never get stuck here
    DeviceOrientationEvent.requestPermission().then(r => { answer = r; if (r === 'granted') listen(); }, () => {}).then(begin);
  });
  // Phones can stop the sensors while the app is in the background.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (!tapFirst || answer === 'granted')) listen(); });
  // Locate button: if the compass still isn't working after a moment, say how to fix it.
  function checkCompass() {
    if (!tapFirst) return;
    setTimeout(() => {
      if (compassWorks()) return;
      if (answer === 'denied') problem('The compass is turned off. Close this tab, open Heads Up! again, tap Start and choose Allow.');
      else if (answer === 'granted') problem('No compass reading from your phone. Check Settings, Privacy & Security, Location Services, System Services, Compass Calibration is on.');
    }, 2500);
  }
  function onTurn(e) {
    let h = e.webkitCompassHeading;
    if (h == null && e.absolute && e.alpha != null) {
      // Which way the top of the phone points, or its back when held upright. Works at any tilt.
      const r = Math.PI / 180, a = e.alpha * r, b = (e.beta || 0) * r, g = (e.gamma || 0) * r;
      h = Math.atan2(-Math.cos(b) * Math.sin(a) - Math.cos(a) * Math.sin(g) - Math.cos(g) * Math.sin(a) * Math.sin(b),
        Math.cos(b) * Math.cos(a) - Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.cos(g) * Math.sin(b)) / r;
    }
    // iPhones often report a poor accuracy (-1) but still give a usable direction. Only a negative direction means none.
    if (h == null || isNaN(h) || h < -180 || (e.webkitCompassHeading != null && h < 0)) return;
    compassAt = Date.now();
    h += screen.orientation?.angle || 0;   // phone turned sideways
    compass = (h + 720) % 360;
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
    if (first && landed && !nav && !lookedAround) setFollow(true);   // location arrived after the fly-in: glide to it
    trackKm(p, accuracy, speed);
    if (nav) navUpdate(p);
    checkAhead(p);
    checkSpots(p); loadSpots();
    refreshNearButtons();
  }

  let watchId = null, gpsWarned = false;
  function watchGps() {
    if (watchId !== null || !navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(
      pos => onPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, pos.coords.heading, pos.coords.speed),
      err => {   // only a refusal stops us; a slow or lost signal just waits for the next fix
        if (err.code !== 1) return;
        navigator.geolocation.clearWatch(watchId); watchId = null;
        if (!gpsWarned) { gpsWarned = true; problem('Location is off. Turn it on for directions and reports.'); }
      },
      { enableHighAccuracy: true, maximumAge: 1000 });
  }
  $('btn-locate').addEventListener('click', () => {
    gpsWarned = false; startCompass(); watchGps(); checkCompass();
    if (myPos) setFollow(true);
  });

  // ---------- Alerts on approach ----------
  // Warn once when an alert is ahead of you (on your route, or in the direction you're
  // heading and getting closer) and within your warning distance.
  const warned = new Map(), lastDist = new Map();
  function checkAhead(p) {
    const W = WARN_RANGE;
    const busy = !$('banner').hidden && Date.now() - warn.at < 6000;   // let people read one before the next
    for (const a of live()) {
      markers[a.id]?.getElement().firstChild.classList.toggle('near', metres(p, at(a)) <= 100 + (TYPES[a.type].radius || 0));
    }
    for (const a of live()) {
      if (!affects(a)) continue;
      const r = TYPES[a.type].radius || 0, d = Math.max(0, metres(p, at(a)) - r), prev = lastDist.get(a.id);
      lastDist.set(a.id, d);
      if (busy || Date.now() - (warned.get(a.id) || 0) < 30 * 6e4) continue;   // not again for 30 min
      let ahead, dist = d;
      const onRoute = nav?.plan.onRoute.get(a.id);
      if (a.range) ahead = d <= a.range;   // custom report: pops up anywhere this close
      else if (onRoute != null) {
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

  // ---------- Access alerts ----------
  // Stairs, no footpath, unpaved and so on, as you come up to them: that stretch pulses softly on the
  // map and a small note stays up until you're past it. Nothing to vote on. Everyone gets these, navigating
  // or not, and also for things beside the route: people may step off it, or want to know.
  const PULSE = 900;   // ms each way; slow on purpose, so it glows rather than flashes
  let nearSpots = [], spotSaid = new Map(), bright = false;
  function checkSpots(p) {
    const mode = state.profile.mode, range = mode === 'bike' ? 60 : 35, next = [];
    for (const s of Spots.list(state.cleared)) {
      if (!Spots.KINDS[s.kind].alert.includes(mode)) continue;
      const first = s.point || s.line[0];
      if (Math.abs(first[0] - p[0]) > 0.02 || Math.abs(first[1] - p[1]) > 0.02) continue;
      const q = s.point || Geo.snap([s.line], p), d = metres(p, q);
      if (d > range + 15) continue;
      const to = bearing(p, q), turn = heading == null || d < 3 ? 0 : angleDiff(heading, to), was = nearSpots.some(n => n.key === Spots.key(s));
      const where = turn <= 40 ? 'ahead' : (to - heading + 360) % 360 < 180 ? 'to your right' : 'to your left';
      const on = d <= 9;
      if (on || turn <= 100 && d <= range + (was ? 10 : 0)) next.push({ s, d, on, where, key: Spots.key(s) });
    }
    next.sort((a, b) => a.d - b.d);
    const changed = next.map(n => n.key).sort().join() !== nearSpots.map(n => n.key).sort().join();
    nearSpots = next;
    if (changed) drawGlow();
    if (!next.length) return reveal($('spot-note'), false);
    const { s, d, on, where } = next[0], k = Spots.KINDS[s.kind], el = $('spot-note');
    $('spot-pic').innerHTML = icon(k.icon); $('spot-pic').style.setProperty('--bg', k.sure ? '#ffe1e1' : '#fff0cc');
    $('spot-title').textContent = on ? k.title : `${k.title} · ${fmtDist(Math.max(5, d))} ${where}`;
    $('spot-why').textContent = k.why + (s.kind === 'steps' && routeUses(s) === false ? " Your route doesn't use them." : '');
    el.classList.toggle('maybe', !k.sure);
    if (el.hidden || el.classList.contains('closing')) reveal(el, true);
    // Say it once per stretch of the same thing, not at every corner.
    if (Date.now() - (spotSaid.get(s.kind) || 0) > 90000) { try { navigator.vibrate?.(80); } catch (e) {} say(`${k.title}. ${k.why}`); }
    spotSaid.set(s.kind, Date.now());
  }
  // While navigating: does the route really go up or down these stairs? (null = we couldn't check)
  const routeUses = s => !nav?.plan.checked ? null : nav.plan.stairs.some(q => metres(q, Geo.snap([s.line], q)) < 6);
  const drawGlow = () => setData('glow', Spots.geojson(nearSpots.map(n => n.s)));
  setInterval(() => {
    if (!nearSpots.length || document.hidden || !map.getLayer('glow-line')) return;
    bright = reduced() ? true : !bright;   // "reduce motion": steady, no pulse
    map.setPaintProperty('glow-wide', 'line-opacity', bright ? 0.45 : 0.08);
    map.setPaintProperty('glow-line', 'line-opacity', bright ? 0.85 : 0.25);
    map.setPaintProperty('glow-point', 'circle-opacity', bright ? 0.7 : 0.15);
  }, PULSE);

  let bannerAlert = null, bannerTimer;
  function warn(a, d, inside) {
    const t = TYPES[a.type];
    bannerAlert = a; warn.at = Date.now();
    $('banner-bubble').style.setProperty('--bg', t.bg);
    $('banner-bubble').innerHTML = picture(a.icon || t.icon);
    $('banner-title').textContent = a.range ? label(a) : inside ? `You're in a ${label(a).toLowerCase()}` : `${label(a)} · ${fmtDist(d)} ahead`;
    // Same buttons as the report itself.
    const canRespond = a.by !== userId && !a.responders[userId] && choices(a).length > 0;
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
    say(a.range ? `Heads up! ${label(a)}. ${a.note}` : inside ? `Heads up! You're in a ${label(a)}.` : `Heads up! ${label(a)}, ${fmtDist(d).replace(' m', ' metres').replace(' km', ' kilometres')} ahead.`);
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

  $('banner-x').addEventListener('click', () => reveal($('banner'), false));

  // ---------- Distance ----------
  // Counted quietly whenever the app has your location. No trips to start or finish.
  let kmLast = null;
  function trackKm(p, accuracy, spd) {
    if (accuracy > 35) return;                                 // poor GPS fixes don't count
    if (spd != null && spd > 9) { kmLast = null; return; }     // faster than a bike: probably in a car or train
    const step = kmLast ? metres(kmLast, p) : 0;
    if (!kmLast || step > 500) { kmLast = p; return; }
    if (step < 8) return;                                      // GPS jitter while standing still
    state.km[state.profile.mode] += step / 1000; kmLast = p;
    if (Date.now() - (trackKm.saved || 0) > 15000) { trackKm.saved = Date.now(); save(); if (tab === 'profile') renderProfile(); }
  }

  // ---------- Search ----------
  let searchTimer, searchSeq = 0;
  const near = view => (!view && myPos) || [map.getCenter().lat, map.getCenter().lng];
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

  // Reported barriers to go around: the 40 closest to this trip (the service takes 50, and we keep room for stairs).
  function barriers(from, to, mode) {
    const reach = metres(from, to) * 1.5 + 300;   // further off than this, no sensible route goes there
    return live().filter(a => blocks(a, mode)).map(at).filter(p => metres(p, from) > 40 && metres(p, to) > 40 && metres(p, from) + metres(p, to) < reach)
      .sort((a, b) => metres(a, from) + metres(a, to) - metres(b, from) - metres(b, to)).slice(0, 40);
  }
  // Known gates, steep paths and so on that this traveller shouldn't be sent through. (Stairs are checked in geo.js.)
  function hardSpots(from, to, mode) {
    return Spots.list(state.cleared).filter(s => s.kind !== 'steps' && s.kind !== 'unpaved' && Spots.KINDS[s.kind].avoid.includes(mode)).map(s => s.point || s.line[s.line.length >> 1])
      .filter(p => metres(p, from) > 40 && metres(p, to) > 40).sort((a, b) => metres(a, from) + metres(a, to) - metres(b, from) - metres(b, to)).slice(0, 10);
  }
  // Wheelchairs and bikes never get a route with stairs; wheelchairs also not one we couldn't check.
  function whyNot(p, mode) {
    if (mode !== 'walk' && p.hasStairs) return "Every way we found has stairs, so we can't guide you there. Try a nearby street or another entrance.";
    if (mode === 'wheelchair' && p.basic) return "We can't check for stairs right now, so we won't guide you. Please try again soon.";
    return '';
  }
  async function planTo(r, from) {
    dest = r;
    if (nav) endNav();
    showTab('map'); reveal($('sheet-route'), true);
    $('route-title').textContent = r.name;
    $('route-sum').textContent = 'Finding the best way...';
    $('route-alerts').innerHTML = ''; $('route-go').disabled = true;
    from = from || myPos;
    const guess = !from;
    if (guess) from = near();
    const mode = state.profile.mode;
    // Route around reported barriers that matter for how you travel.
    const avoid = barriers(from, [r.lat, r.lng], mode);
    try { plan = await Geo.route(from, [r.lat, r.lng], mode, avoid, hardSpots(from, [r.lat, r.lng], mode)); }
    catch (e) { plan = null; $('route-sum').textContent = "Couldn't reach the directions service. Check your connection and try again."; return; }
    if (dest !== r) return;
    plan.from = from;
    markOnRoute(plan);
    drawRoute();
    const b = plan.line.reduce((bb, p) => bb.extend(ll(p)), new maplibregl.LngLatBounds(ll(plan.line[0]), ll(plan.line[0])));
    follow = false; map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(b, { padding: { top: 90, bottom: $('sheet-route').offsetHeight + 30, left: 40, right: 40 }, pitch: 0, bearing: 0, maxZoom: 17 });
    setFollow(false);
    const mins = Math.max(1, Math.round(plan.total / MODES[mode].speed / 60));
    const notes = [], stop = whyNot(plan, mode);
    if (guess) notes.push('From the middle of the map, as your location is off');
    if (plan.paths != null) notes.push(`${Math.round(plan.paths * 100)}% on footpaths${mode === 'bike' ? ' and bike paths' : ''}`);
    if (mode !== 'walk' && plan.checked && !plan.hasStairs) notes.push('No stairs');
    if (mode === 'walk' && plan.hasStairs) notes.push('Includes stairs');
    if (plan.avoided) notes.push(`Avoiding ${plan.avoided} reported barrier${plan.avoided > 1 ? 's' : ''}`);
    if (plan.couldntAvoid) notes.push("Couldn't find a way around every barrier");
    if (plan.basic) notes.push("Backup directions: can't check for stairs");
    $('route-sum').textContent = `${MODES[mode].label} · ${fmtDist(plan.total)} · about ${mins} min` + (notes.length ? ' · ' + notes.join(' · ') : '');
    const hits = visible().filter(a => plan.onRoute.has(a.id)).sort((x, y) => plan.onRoute.get(x.id) - plan.onRoute.get(y.id));
    $('route-alerts').innerHTML = hits.length ? hits.map(a => `<li>${bubble(a)}<div><b>${esc(label(a))}</b><small>${fmtDist(plan.onRoute.get(a.id))} into the route</small></div></li>`).join('')
      : '<li class="empty">No alerts on this route</li>';
    if (stop) $('route-sum').textContent = stop;
    $('route-go').disabled = !!stop;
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
  $('route-cancel').addEventListener('click', () => { cancelRoute(); if (myPos) setFollow(true); });
  $('route-go').addEventListener('click', startNav);

  // ---------- Turn-by-turn ----------
  function setVoice(on) {
    state.profile.voice = on; save();
    $('btn-mute').innerHTML = icon(on ? 'sound' : 'muted');
    $('btn-mute').setAttribute('aria-label', on ? 'Mute spoken directions' : 'Turn spoken directions back on');
    $('btn-mute').setAttribute('aria-pressed', !on);
    if (!on) try { speechSynthesis.cancel(); } catch (e) {}
  }
  $('btn-mute').addEventListener('click', () => setVoice(!state.profile.voice));
  let nav = null;
  function startNav() {
    if (!plan) return;
    startCompass(); watchGps();
    nav = { plan, seg: 0, along: 0, off: 0, lastReroute: 0, spoke: new Set() };
    reveal($('sheet-route'), false); $('search').hidden = true;
    $('turn').hidden = false; $('navbar').hidden = false;
    document.querySelector('.fabs').classList.add('up'); adminUi();
    warned.clear(); lastDist.clear(); setFollow(true);
    const s0 = plan.steps[0];
    if (s0) { say(s0.say); nav.spoke.add(0); }
    if (myPos) navUpdate(myPos);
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
    $('turn-text').textContent = 'Finding a new way...'; say('Re-routing');
    const mode = state.profile.mode;
    const avoid = barriers(p, [dest.lat, dest.lng], mode);
    try {
      const np = await Geo.route(p, [dest.lat, dest.lng], mode, avoid, hardSpots(p, [dest.lat, dest.lng], mode));
      if (!nav) return;
      if (whyNot(np, mode)) { problem('No step-free way from here. Head back to your route.'); say('No step-free way from here. Head back to your route.'); return; }
      markOnRoute(np); plan = np; nav.plan = np; nav.seg = 0; nav.spoke = new Set(); drawRoute();
    } catch (e) { problem("Couldn't get new directions. Keep going or try again."); }
  }
  function arrive() {
    if (!nav) return;
    state.profile.routes = (state.profile.routes || 0) + 1; save();
    say("You've arrived. Nice one!");
    endNav();
    showSuccess("You've arrived!");
  }
  function endNav() {
    nav = null; plan = null;
    $('turn').hidden = true; $('navbar').hidden = true; $('search').hidden = false;
    document.querySelector('.fabs').classList.remove('up'); adminUi();
    $('q').value = ''; $('q-ph').hidden = false;
    drawRoute();
    if (myPos) return setFollow(true);   // back to your chosen view
    map.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 800 });
  }
  $('nav-end').addEventListener('click', endNav);

  // ---------- Reporting ----------
  // draft: something was chosen and the sheet was closed without Cancel; it comes back as it was.
  // where: 'here' (your GPS position) or 'pick' (admin: a spot tapped on the map, pickAt).
  let reporting = false, draft = false, picking = false, chosen = null, chosenSub = null, where = 'here', pickAt = null, pickMarker = null;
  $('type-grid').innerHTML = Object.entries(TYPES).map(([k, t]) => `<button data-type="${k}" id="type-${k}">${bubble({ type: k })}<span>${t.label}</span></button>`).join('');
  function canSend() { $('report-send').disabled = !chosen || (!!TYPES[chosen].subtypes && !chosenSub) || (chosen === 'custom' && !($('c-title').value.trim() && customModes().length)) || !(where === 'pick' ? pickAt : myPos); }
  $('type-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    chosen = b.dataset.type; chosenSub = null; draft = true;
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.toggle('on', x === b));
    // Second step (Footpath blocked): Hazard, Cars or Roadworks.
    const subs = TYPES[chosen].subtypes;
    $('sub-grid').innerHTML = subs ? Object.entries(subs).map(([k, st]) =>
      `<button data-sub="${k}" id="sub-${k}"><div class="bubble" style="--bg:${TYPES[chosen].bg}">${icon(st.icon)}</div><span>${st.label}</span></button>`).join('') : '';
    $('sub-step').hidden = !subs;
    // Custom reports start off permanent and hidden from the map; untick to change.
    const custom = chosen === 'custom';
    $('custom-step').hidden = !custom; $('r-perm').checked = $('r-hide').checked = custom;
    $('report-note').placeholder = custom ? "e.g. This road doesn't have a footpath. Cross at the lights." : NOTE_HINT;
    if (subs) $('sub-step').scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    canSend();
  });
  $('sub-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-sub]'); if (!b) return;
    chosenSub = b.dataset.sub;
    document.querySelectorAll('#sub-grid button').forEach(x => x.classList.toggle('on', x === b));
    canSend();
  });
  // Custom report (admin): pick a picture or type any emoji, then write exactly what it says.
  const NOTE_HINT = $('report-note').placeholder;
  let customIcon = CUSTOM_ICONS[0];
  const customModes = () => [...document.querySelectorAll('#c-modes input:checked')].map(x => x.value);
  $('c-icons').innerHTML = CUSTOM_ICONS.map(n => `<button type="button" data-pic="${n}" aria-label="${ICON.has(n) ? n.replace(/[A-Z]/g, c => ' ' + c.toLowerCase()) : n}"><div class="bubble" style="--bg:${TYPES.custom.bg}">${picture(n)}</div></button>`).join('');
  $('c-modes').innerHTML = Object.entries(MODES).map(([k, m]) => `<label class="check"><input type="checkbox" value="${k}" checked> ${m.label}</label>`).join('');
  function setCustomIcon(n) { customIcon = n; document.querySelectorAll('#c-icons button').forEach(b => b.classList.toggle('on', b.dataset.pic === n)); }
  $('c-icons').addEventListener('click', e => { const b = e.target.closest('[data-pic]'); if (b) { $('c-emoji').value = ''; setCustomIcon(b.dataset.pic); } });
  $('c-emoji').addEventListener('input', e => {   // keep just the last whole emoji typed
    const v = e.target.value.trim(), all = window.Intl?.Segmenter ? [...new Intl.Segmenter().segment(v)].map(s => s.segment) : [...v];
    e.target.value = all.pop() || ''; setCustomIcon(e.target.value || CUSTOM_ICONS[0]);
  });
  $('c-title').addEventListener('input', canSend); $('c-modes').addEventListener('change', canSend);
  function startCustom(p, title, pic) {
    resetReport(); startReport();
    placePick(p); $('type-custom').click(); $('c-title').value = title; setCustomIcon(pic); canSend();
  }
  function resetReport() {
    draft = false; chosen = null; chosenSub = null; pickAt = null; where = 'here';
    pickMarker?.remove(); pickMarker = null;
    $('report-note').value = '';
    $('sub-step').hidden = true; $('r-perm').checked = $('r-block').checked = $('r-hide').checked = false;
    $('custom-step').hidden = true; $('c-title').value = $('c-emoji').value = ''; $('c-range').value = '50'; setCustomIcon(CUSTOM_ICONS[0]);
    document.querySelectorAll('#c-modes input').forEach(x => (x.checked = true)); $('report-note').placeholder = NOTE_HINT;
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.remove('on'));
  }
  function startReport() {
    if (tab !== 'map') showTab('map');
    // Reports go exactly where you're standing, so we need your location (admins can pick a spot instead).
    if (!myPos && !isAdmin()) { watchGps(); return problem('Turn on location to report. Reports go exactly where you are.'); }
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
    if (!keep) resetReport();   // a draft comes back next time you tap Report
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
    if (b.dataset.where === 'pick') startPick(); else if (myPos) setWhere('here'); else problem('Turn on location to use where you are');
  });
  $('pick-cancel').addEventListener('click', () => { stopPick(); setWhere(pickAt ? 'pick' : myPos ? 'here' : 'pick'); reveal($('sheet-report'), true); });
  $('btn-report').addEventListener('click', () => (reporting ? endReport(true) : startReport()));
  $('report-cancel').addEventListener('click', () => endReport(false));

  // Tapping the map closes whatever is open: a report (kept as a draft), Alerts or Profile.
  map.on('click', e => {
    if (e.originalEvent?.target?.closest?.('.maplibregl-popup, .maplibregl-marker')) return;
    if (picking) return placePick([e.lngLat.lat, e.lngLat.lng]);
    if (reporting) endReport(true);
    if (tab !== 'map') return showTab('map');
    if (!nav) openSpot(e);
  });
  $('report-send').addEventListener('click', () => {
    const p = where === 'pick' ? pickAt : myPos;
    if ($('report-send').disabled || !p) return;
    const f = { type: chosen, sub: chosenSub, note: $('report-note').value.trim().slice(0, 280) };
    if (isAdmin()) for (const [id, k] of [['r-perm', 'permanent'], ['r-block', 'block'], ['r-hide', 'hidden']]) if ($(id).checked) f[k] = true;
    if (chosen === 'custom') Object.assign(f, { title: $('c-title').value.trim().slice(0, 60), icon: customIcon, modes: customModes(), range: +$('c-range').value });
    const here = where === 'here';
    state.profile.reports++;
    const a = addReport(f, p);
    if (here) warned.set(a.id, Date.now());   // you're standing at it: no need to warn you
    endReport(false); renderProfile();
    showSuccess(f.hidden ? 'Report saved' : 'Report posted');
  });
  function addReport(fields, p) {
    const now = Date.now();
    const a = { id: 'a' + now.toString(36) + Math.random().toString(36).slice(2, 6), sub: null, note: '', ...fields, lat: p[0], lng: p[1], created: now, lastStillThere: now,
      by: userId, byName: 'Someone', stillThere: 0, notThere: 0, responders: {}, source: 'user' };
    state.alerts.push(a); save(); drawMap(a.id);
    return a;
  }
  let successTimer;
  function showSuccess(text) {
    const el = $('success'); $('success-text').textContent = text;
    el.hidden = false; el.classList.remove('out'); void el.offsetWidth; el.classList.add('in');
    clearTimeout(successTimer);
    successTimer = setTimeout(() => { el.classList.add('out'); successTimer = setTimeout(() => { el.hidden = true; el.classList.remove('in', 'out'); }, 250); }, 1000);
  }

  // ---------- Messages to everyone ----------
  // They live in messages.json next to the app, so everyone gets them and only people who can change
  // the GitHub repository can send them. Each: { id, kind, icon, title, text, until }.
  const KINDS = { warning: '⚠️', info: '📣', fun: '🎉' };
  const EDIT_URL = 'https://github.com/LoogaBooga/heads-up/edit/main/messages.json';
  const SHOW_FOR = 10;         // seconds on screen before it shrinks into the little button
  const RELAUNCH = 5 * 60000;  // away this long counts as opening the app again
  let sent = [], showing = null, queue = [], asked = false, left = 0;
  const popped = new Set();    // already popped up since the app was opened
  const current = list => list.filter(m => m && m.id && m.title && m.until > Date.now()).filter((m, i, all) => all.findIndex(x => x.id === m.id) === i);
  // Pasting on a phone is fiddly: also understand a list pasted inside, before or after the old one.
  function readMessages(text) {
    try { return [JSON.parse(text)].flat(Infinity); } catch (e) {}
    return (text.match(/\{[^{}]*\}/g) || []).flatMap(t => { try { return [JSON.parse(t)]; } catch (e) { return []; } });
  }
  async function checkMessages() {
    try {
      const r = await fetch('messages.json?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
      if (!r.ok) return;
      sent = current(readMessages(await r.text()));
    } catch (e) { return; }   // no connection: keep what we have
    state.seen = (state.seen || []).slice(-100);
    popUp(); drawSent();
  }
  // Warnings pop up every time the app is opened; news and celebrations only once ever. After that they
  // sit in the little button at the top right until they run out.
  function popUp() {
    sent = current(sent).sort((a, b) => (b.kind === 'warning') - (a.kind === 'warning'));   // warnings first
    queue = queue.filter(m => sent.some(x => x.id === m.id));
    for (const m of sent) {
      if (popped.has(m.id)) continue;
      popped.add(m.id);
      if (m.kind === 'warning' || !(state.seen || []).includes(m.id)) queue.push(m);
    }
    if (showing && !showing.preview && !sent.some(m => m.id === showing.id)) closeMessage();   // taken down
    else if (!showing) nextMessage();
    drawMessageButton();
  }
  function nextMessage() { const m = queue.shift(); if (m) showMessage(m); else asked = false; }
  function showMessage(m) {
    showing = m; left = SHOW_FOR;
    $('message').className = (KINDS[m.kind] ? m.kind : 'info') + (asked || m.preview ? ' asked' : '');
    $('message-pic').textContent = m.icon || KINDS[m.kind] || KINDS.info;
    $('message-title').textContent = m.title; $('message-text').textContent = m.text || '';
    reveal($('message'), true); drawMessageButton();
  }
  function closeMessage() {
    if (showing && !showing.preview && !state.seen.includes(showing.id)) { state.seen.push(showing.id); save(); }
    showing = null; reveal($('message'), false); drawMessageButton();
    setTimeout(() => { if (!showing) nextMessage(); }, 400);
  }
  function drawMessageButton() {
    const m = sent[0], el = $('btn-message');
    el.hidden = !m || !!showing;
    if (!m) return;
    el.className = KINDS[m.kind] ? m.kind : 'info';
    el.innerHTML = `<span>${esc(KINDS[m.kind] || KINDS.info)}</span>${sent.length > 1 ? `<i>${sent.length}</i>` : ''}`;
    el.setAttribute('aria-label', `Show message: ${m.title}`);
  }
  $('message-ok').addEventListener('click', closeMessage);
  $('btn-message').addEventListener('click', () => { asked = true; queue = [...sent]; nextMessage(); });
  // Shrinks by itself, counting only while it can be seen. One you opened yourself stays until OK.
  setInterval(() => {
    if (!showing || asked || showing.preview || document.hidden || !loaded || getComputedStyle($('message')).visibility === 'hidden') return;
    if (--left <= 0) closeMessage();
  }, 1000);
  setInterval(() => { if (!document.hidden) checkMessages(); }, 5 * 60000);
  let awaySince = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { awaySince = Date.now(); return; }
    if (awaySince && Date.now() - awaySince > RELAUNCH) popped.clear();
    checkMessages();
  });

  // Admin: write one, preview it, then paste it into GitHub.
  const write = () => {
    const title = $('m-title').value.trim(), kind = $('m-kind').value;
    return title && { id: 'm' + Date.now().toString(36), kind, icon: $('m-icon').value.trim() || KINDS[kind], title, text: $('m-text').value.trim(), until: Date.now() + $('m-days').value * 864e5 };
  };
  function drawSent() {
    $('m-sent').innerHTML = current(sent).map(m => `<li><span class="emo">${esc(m.icon)}</span><div><b>${esc(m.title)}</b><small>Until ${esc(new Date(m.until).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</small></div>
      <button data-unsend="${esc(m.id)}">Take down</button></li>`).join('');
    $('m-sent-head').hidden = !current(sent).length;
  }
  async function copyMessages(list) {
    const text = JSON.stringify(list, null, 2) + '\n';
    $('m-code').value = text; $('m-publish').hidden = false;
    try { await navigator.clipboard.writeText(text); $('m-copied').textContent = 'Copied.'; }
    catch (e) { $('m-copied').textContent = "Couldn't copy by itself. Copy the text below."; $('m-code').hidden = false; }
    $('m-publish').scrollIntoView({ block: 'nearest' });
  }
  $('m-github').href = EDIT_URL;
  $('m-title').addEventListener('input', () => { $('m-preview').disabled = $('m-send').disabled = !$('m-title').value.trim(); });
  $('m-preview').addEventListener('click', () => { const m = write(); if (m) { showTab('map'); showMessage({ ...m, preview: true }); } });
  $('m-send').addEventListener('click', () => { const m = write(); if (m) copyMessages([...current(sent), m]); });
  $('m-sent').addEventListener('click', e => { const b = e.target.closest('[data-unsend]'); if (b) copyMessages(current(sent).filter(m => m.id !== b.dataset.unsend)); });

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
    const rows = visible().filter(a => !only || affects(a)).map(a => ({ a, d: metres(here, at(a)) }))
      .sort((x, y) => (wc && TYPES[y.a.type].barrier) - (wc && TYPES[x.a.type].barrier) || x.d - y.d);
    $('alert-list').innerHTML = rows.length ? rows.map(({ a, d }) => `
      <li class="${wc && TYPES[a.type].barrier ? 'barrier' : ''}" data-go="${esc(a.id)}">${bubble(a)}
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
    if (myPos) checkSpots(myPos);
  }
  document.querySelectorAll('#modes button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  const VIEWS = { '3d': '3D', '2d': '2D', pov: 'Street' };
  const showBuildings = () => { if (map.getLayer('building-3d')) map.setLayoutProperty('building-3d', 'visibility', state.profile.view === '2d' ? 'none' : 'visible'); };
  function setView(v) {
    state.profile.view = v; save();
    document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v));
    $('btn-view').textContent = VIEWS[v]; $('btn-view').setAttribute('aria-label', `Map view: ${VIEWS[v]}. Tap to change`);
    map.touchPitch[v === '2d' ? 'disable' : 'enable']();   // flat stays flat
    me.setPitchAlignment(v === 'pov' ? 'viewport' : 'map');   // stand the arrow up at street level
    showBuildings();
  }
  // Switches straight away, wherever you're looking. Street level needs to know where you are.
  function pickView(v) {
    setView(v);
    if (tab !== 'map') showTab('map');
    if (v === 'pov' && !myPos) problem('Turn on location to use the street view');
    if (plan && !nav) return;              // looking over a route: use it once you start
    if (myPos && (follow || v === 'pov')) setFollow(true);
    else map.easeTo({ pitch: v === '2d' ? 0 : 60, duration: reduced() ? 0 : 500 });
  }
  document.querySelectorAll('#views button').forEach(b => b.addEventListener('click', () => pickView(b.dataset.view)));
  $('btn-view').addEventListener('click', () => { const k = Object.keys(VIEWS); pickView(k[(k.indexOf(state.profile.view) + 1) % k.length]); });

  function setTheme(t) {
    const before = theme();
    state.profile.theme = t; save();
    document.documentElement.dataset.theme = theme();
    document.querySelectorAll('#themes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.themeSet === t));
    if (theme() !== before) map.setStyle(MapStyle.build(theme()), { diff: false });
  }
  document.querySelectorAll('#themes button').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.themeSet)));
  darkPhone.addEventListener?.('change', () => {
    if (state.profile.theme !== 'auto') return;
    document.documentElement.dataset.theme = theme(); map.setStyle(MapStyle.build(theme()), { diff: false });
  });

  function renderProfile() {
    const p = state.profile, by = state.km;
    const total = Object.values(by).reduce((s, k) => s + k, 0);
    const max = Math.max(...Object.values(by), 0.001), checked = p.checkedBefore + Object.keys(state.votes).length;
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
  setMode(state.profile.mode); setView(state.profile.view); setTheme(state.profile.theme); setNorth(state.profile.north); renderProfile(); adminUi();
  setVoice(state.profile.voice);
  watchGps(); openCompass(); checkMessages();

  // Hooks for automated tests.
  window.HeadsUp = { onPosition, state, planTo, respond, adminAction, get nav() { return nav; }, get myPos() { return myPos; }, get follow() { return follow; }, me, map };
}
