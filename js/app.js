// Kerbside app logic. Everything is kept in this browser (localStorage) for now;
// see README.md for moving alerts and profiles to a shared backend.
{
  const KEY = 'kerbside.v1';
  const WARN_DISTANCE = 120; // metres: how close before we warn you
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Storage ----------
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.alerts) {
        // Moved from the Brisbane demo: swap old sample alerts for the new ones.
        if (s.alerts.some(a => a.source === 'sample' && a.lat > -30)) s.alerts = s.alerts.filter(a => a.source !== 'sample').concat(sampleAlerts());
        return s;
      }
    } catch (e) { /* storage unavailable or corrupt: start fresh */ }
    return {
      alerts: sampleAlerts(),
      votes: {},               // alertId -> 'up' | 'down'
      trips: [],               // {start, end, mode, km}
      profile: { name: '', mode: 'walk', voice: false, reports: 0 },
    };
  }
  const state = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };

  // ---------- Helpers ----------
  function metres(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const pinHtml = type => `<div class="pin" style="--c:${TYPES[type].color}"><svg viewBox="0 0 24 24">${ICONS[type]}</svg></div>`;
  const ago = t => {
    const m = Math.round((Date.now() - t) / 6e4);
    if (m < 60) return m + ' min ago';
    if (m < 1440) return Math.round(m / 60) + ' h ago';
    return Math.round(m / 1440) + ' d ago';
  };
  const affectsMode = (a, mode) => TYPES[a.type].modes.includes(mode);
  const live = () => state.alerts.filter(a => a.expires > Date.now());
  const fmtDur = ms => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  let toastTimer;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2800);
  }

  // ---------- Map ----------
  const map = L.map('map', { zoomControl: false }).setView(DEFAULT_CENTRE, 16);
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 20, subdomains: 'abcd',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  }).addTo(map);

  const layer = L.layerGroup().addTo(map);
  let meMarker = null, tripLine = null;

  function drawMap() {
    layer.clearLayers();
    const mode = state.profile.mode;
    for (const a of live()) {
      const t = TYPES[a.type], relevant = affectsMode(a, mode);
      if (t.radius) L.circle([a.lat, a.lng], { radius: t.radius, color: t.color, weight: 1, fillOpacity: 0.12, dashArray: '4 4' }).addTo(layer);
      const icon = L.divIcon({ html: pinHtml(a.type), className: 'marker' + (relevant ? '' : ' faded'), iconSize: [36, 36], iconAnchor: [18, 18] });
      L.marker([a.lat, a.lng], { icon, title: t.label }).addTo(layer).bindPopup(() => popupHtml(a));
    }
    const n = live().filter(a => affectsMode(a, mode)).length;
    $('alert-count').textContent = n ? `(${n})` : '';
  }

  function popupHtml(a) {
    const t = TYPES[a.type], v = state.votes[a.id];
    return `<div class="pop"><strong>${esc(t.label)}</strong>
      ${a.note ? `<p>${esc(a.note)}</p>` : ''}
      <small>${esc(a.by)} · ${ago(a.created)} · ${a.up} confirmed${a.down ? ', ' + a.down + ' say gone' : ''}</small>
      <div class="row">
        <button data-vote="up" data-id="${esc(a.id)}" ${v ? 'disabled' : ''}>Still there</button>
        <button data-vote="down" data-id="${esc(a.id)}" ${v ? 'disabled' : ''}>Gone</button>
      </div></div>`;
  }

  // Waze-style confirmation: 2 more "gone" than "still there" removes it.
  function vote(id, dir) {
    const a = state.alerts.find(x => x.id === id);
    if (!a || state.votes[id]) return;
    state.votes[id] = dir;
    if (dir === 'up') { a.up++; a.expires = Math.max(a.expires, Date.now() + TYPES[a.type].ttlDays * 864e5); }
    else a.down++;
    if (a.down > a.up) state.alerts = state.alerts.filter(x => x.id !== id);
    save(); map.closePopup(); drawMap(); renderAlerts(); renderProfile();
    toast(dir === 'up' ? 'Thanks, alert confirmed' : 'Thanks, we\'ll clear it if others agree');
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-vote]');
    if (b) vote(b.dataset.id, b.dataset.vote);
  });

  // ---------- Mode ----------
  function setMode(mode) {
    state.profile.mode = mode; save();
    document.querySelectorAll('.modes button').forEach(b => b.setAttribute('aria-checked', b.dataset.mode === mode));
    document.body.dataset.mode = mode;
    drawMap(); renderAlerts();
  }
  document.querySelectorAll('.modes button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // ---------- Tabs / sheets ----------
  let tab = 'map';
  function showTab(name) {
    if (reporting) endReport();
    tab = name;
    document.querySelectorAll('#tabs button').forEach(b => b.toggleAttribute('aria-current', b.dataset.tab === name));
    $('sheet-alerts').hidden = name !== 'alerts';
    $('sheet-profile').hidden = name !== 'profile';
    if (name === 'alerts') renderAlerts();
    if (name === 'profile') renderProfile();
  }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // ---------- Alerts list ----------
  function renderAlerts() {
    const mode = state.profile.mode, only = $('only-mine').checked;
    const c = map.getCenter(), here = myPos || [c.lat, c.lng];
    const rows = live()
      .filter(a => !only || affectsMode(a, mode))
      .map(a => ({ a, d: metres(here, [a.lat, a.lng]) }))
      .sort((x, y) => (TYPES[y.a.type].barrier && mode === 'wheelchair') - (TYPES[x.a.type].barrier && mode === 'wheelchair') || x.d - y.d);
    $('alert-list').innerHTML = rows.length ? rows.map(({ a, d }) => `
      <li class="${TYPES[a.type].barrier && mode === 'wheelchair' ? 'barrier' : ''}" data-go="${esc(a.id)}">
        ${pinHtml(a.type)}
        <div><strong>${esc(TYPES[a.type].label)}</strong><span>${a.note ? esc(a.note) : ''}</span>
        <small>${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'} away · ${ago(a.created)}</small></div>
      </li>`).join('') : '<li class="empty">Nothing reported nearby. Nice.</li>';
  }
  $('only-mine').addEventListener('change', renderAlerts);
  $('alert-list').addEventListener('click', e => {
    const li = e.target.closest('[data-go]'); if (!li) return;
    const a = state.alerts.find(x => x.id === li.dataset.go); if (!a) return;
    showTab('map'); map.setView([a.lat, a.lng], 18);
    layer.eachLayer(m => { if (m.getLatLng && m.getPopup && m.getLatLng().lat === a.lat && m.getLatLng().lng === a.lng) m.openPopup(); });
  });

  // ---------- Reporting ----------
  let reporting = false, chosen = null;
  $('type-grid').innerHTML = Object.entries(TYPES).map(([k, t]) =>
    `<button data-type="${k}" id="type-${k}">${pinHtml(k)}<span>${t.label}</span></button>`).join('');
  $('type-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    chosen = b.dataset.type;
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.toggle('on', x === b));
    $('report-send').disabled = false;
  });
  function startReport() {
    showTab('map');
    reporting = true; chosen = null;
    $('report-note').value = ''; $('report-send').disabled = true;
    document.querySelectorAll('#type-grid button').forEach(x => x.classList.remove('on'));
    $('sheet-report').hidden = false; $('crosshair').hidden = false;
    if (myPos) map.setView(myPos, 18);
  }
  function endReport() { reporting = false; $('sheet-report').hidden = true; $('crosshair').hidden = true; }
  $('btn-report').addEventListener('click', () => (reporting ? endReport() : startReport()));
  $('report-cancel').addEventListener('click', endReport);
  $('report-send').addEventListener('click', () => {
    if (!chosen) return;
    const c = map.getCenter(), now = Date.now();
    const a = {
      id: 'a' + now.toString(36) + Math.random().toString(36).slice(2, 6),
      type: chosen, lat: c.lat, lng: c.lng, note: $('report-note').value.trim().slice(0, 280),
      created: now, expires: now + TYPES[chosen].ttlDays * 864e5,
      up: 1, down: 0, source: 'user', by: state.profile.name || 'You',
    };
    state.alerts.push(a); state.votes[a.id] = 'up'; state.profile.reports++;
    save(); endReport(); drawMap(); renderProfile();
    toast('Alert posted. Thanks for looking out for everyone.');
  });

  // ---------- Location & trips ----------
  let myPos = null, watchId = null, sim = null, trip = null;

  function onPosition(lat, lng, accuracy) {
    const p = [lat, lng];
    if (!meMarker) meMarker = L.circleMarker(p, { radius: 8, color: '#fff', weight: 3, fillColor: '#1971c2', fillOpacity: 1 }).addTo(map);
    else meMarker.setLatLng(p);
    if (trip) {
      // Ignore poor GPS fixes and jitter so km totals stay honest.
      if (accuracy <= 35) {
        const last = trip.path[trip.path.length - 1];
        const step = last ? metres(last, p) : 0;
        if (!last || (step > 4 && step < 500)) { trip.km += step / 1000; trip.path.push(p); tripLine.setLatLngs(trip.path); }
      }
      map.panTo(p, { animate: true });
      checkNearby(p);
    }
    if (!myPos && !trip) map.setView(p, 16); // first fix: jump to where you are
    myPos = p;
  }

  // Warn about alerts ahead that matter for the current mode, once per trip.
  function checkNearby(p) {
    const mode = state.profile.mode;
    for (const a of live()) {
      if (!affectsMode(a, mode) || trip.warned.has(a.id)) continue;
      const d = metres(p, [a.lat, a.lng]) - (TYPES[a.type].radius || 0);
      if (d <= WARN_DISTANCE) { trip.warned.add(a.id); warn(a, Math.max(0, Math.round(d))); break; }
    }
  }

  let bannerAlert = null, bannerTimer;
  function warn(a, d) {
    const t = TYPES[a.type];
    bannerAlert = a;
    $('banner-pin').outerHTML = pinHtml(a.type).replace('class="pin"', 'class="pin" id="banner-pin"');
    $('banner-title').textContent = t.radius && d === 0 ? `You're in a ${t.label.toLowerCase()}` : `${t.label} ${d} m ahead`;
    $('banner-sub').textContent = a.note || '';
    $('banner').className = t.barrier && state.profile.mode === 'wheelchair' ? 'barrier' : '';
    $('banner').hidden = false;
    clearTimeout(bannerTimer); bannerTimer = setTimeout(() => ($('banner').hidden = true), 12000);
    try { navigator.vibrate?.([200, 100, 200]); } catch (e) {}
    if (state.profile.voice && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(t.radius && d === 0 ? `Careful, ${t.label}` : `${t.label}, ${d} metres ahead`);
      speechSynthesis.speak(u);
    }
  }
  $('banner-yes').addEventListener('click', () => { if (bannerAlert) vote(bannerAlert.id, 'up'); $('banner').hidden = true; });
  $('banner-no').addEventListener('click', () => { if (bannerAlert) vote(bannerAlert.id, 'down'); $('banner').hidden = true; });

  function watchGps() {
    if (watchId !== null || !navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(
      pos => onPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy),
      () => toast('Location is off. Turn it on to track trips, or use Simulate in Profile.'),
      { enableHighAccuracy: true, maximumAge: 2000 });
  }

  function startTrip(simulated) {
    trip = { start: Date.now(), mode: state.profile.mode, km: 0, path: [], warned: new Set(), simulated };
    tripLine = L.polyline([], { color: '#00463c', weight: 5, opacity: 0.8 }).addTo(map);
    $('btn-trip').textContent = 'Finish trip'; $('btn-trip').classList.add('on');
    $('trip-hud').hidden = false; tickHud();
    if (myPos && !simulated) onPosition(myPos[0], myPos[1], 0);
    if (!simulated) watchGps();
  }
  function endTrip() {
    if (sim) { clearInterval(sim); sim = null; }
    const t = trip; trip = null;
    $('btn-trip').textContent = 'Start trip'; $('btn-trip').classList.remove('on'); $('trip-hud').hidden = true;
    if (tripLine) { map.removeLayer(tripLine); tripLine = null; }
    if (t.km >= 0.01) {
      state.trips.unshift({ start: t.start, end: Date.now(), mode: t.mode, km: +t.km.toFixed(3), simulated: !!t.simulated, magpie: [...t.warned].some(id => state.alerts.find(a => a.id === id)?.type === 'magpie') });
      save(); renderProfile();
      toast(`Trip saved: ${t.km.toFixed(2)} km`);
    } else toast('Trip too short to save');
  }
  function tickHud() {
    if (!trip) return;
    $('hud-km').textContent = trip.km.toFixed(2) + ' km';
    $('hud-time').textContent = fmtDur(Date.now() - trip.start);
    setTimeout(tickHud, 1000);
  }
  $('btn-trip').addEventListener('click', () => (trip ? endTrip() : startTrip(false)));
  $('btn-locate').addEventListener('click', () => {
    if (myPos) map.setView(myPos, 17);
    else { watchGps(); toast('Finding you...'); navigator.geolocation?.getCurrentPosition(p => map.setView([p.coords.latitude, p.coords.longitude], 17), () => {}); }
  });

  // Pretend trip along SIM_ROUTE, interpolated every ~20 m.
  $('btn-sim').addEventListener('click', () => {
    if (trip) endTrip();
    const pts = [];
    for (let i = 0; i < SIM_ROUTE.length - 1; i++) {
      const a = SIM_ROUTE[i], b = SIM_ROUTE[i + 1], n = Math.max(1, Math.round(metres(a, b) / 20));
      for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    pts.push(SIM_ROUTE[SIM_ROUTE.length - 1]);
    showTab('map'); map.setView(pts[0], 17);
    startTrip(true);
    let i = 0;
    sim = setInterval(() => {
      if (i >= pts.length) return endTrip();
      onPosition(pts[i][0], pts[i][1], 5); i++;
    }, 120);
  });

  // ---------- Profile ----------
  function renderProfile() {
    const p = state.profile, trips = state.trips;
    const total = trips.reduce((s, t) => s + t.km, 0);
    const by = { walk: 0, bike: 0, wheelchair: 0 };
    trips.forEach(t => (by[t.mode] += t.km));
    const max = Math.max(...Object.values(by), 0.001);
    $('p-name').value = p.name; $('p-voice').checked = p.voice;
    $('s-km').textContent = total.toFixed(1);
    $('mode-bars').innerHTML = Object.entries(MODES).map(([k, label]) => `
      <div class="bar"><span>${label}</span><div><i style="width:${(by[k] / max) * 100}%"></i></div><b>${by[k].toFixed(1)} km</b></div>`).join('');
    $('s-trips').textContent = trips.length;
    $('s-reports').textContent = p.reports;
    $('s-votes').textContent = Object.keys(state.votes).length - p.reports;
    const badges = [
      ['First steps', 'Finish a trip', trips.length >= 1],
      ['10 km club', 'Travel 10 km in total', total >= 10],
      ['Century', 'Travel 100 km in total', total >= 100],
      ['Lookout', 'Post your first alert', p.reports >= 1],
      ['Community eyes', 'Post 10 alerts', p.reports >= 10],
      ['Fact checker', 'Confirm or clear 5 alerts', Object.keys(state.votes).length - p.reports >= 5],
      ['Magpie survivor', 'Finish a trip through a swooping zone', trips.some(t => t.magpie)],
    ];
    $('badges').innerHTML = badges.map(([n, d, got]) => `<li class="${got ? 'got' : ''}"><strong>${n}</strong><span>${d}</span></li>`).join('');
    $('trip-list').innerHTML = trips.length ? trips.slice(0, 10).map(t => `
      <li><div><strong>${t.km.toFixed(2)} km · ${MODES[t.mode]}</strong>
      <small>${new Date(t.start).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${fmtDur(t.end - t.start)}${t.simulated ? ' · simulated' : ''}</small></div></li>`).join('')
      : '<li class="empty">No trips yet. Tap Start trip on the map.</li>';
  }
  $('p-name').addEventListener('input', e => { state.profile.name = e.target.value.trim(); save(); });
  $('p-voice').addEventListener('change', e => { state.profile.voice = e.target.checked; save(); });

  // Two-tap reset (no confirm() so it also works inside embedded previews).
  let resetArmed = false;
  $('btn-reset').addEventListener('click', e => {
    if (!resetArmed) { resetArmed = true; e.target.textContent = 'Tap again to erase'; setTimeout(() => { resetArmed = false; e.target.textContent = 'Reset all data'; }, 3000); return; }
    try { localStorage.removeItem(KEY); } catch (err) {}
    location.reload();
  });

  // ---------- Start ----------
  state.alerts = state.alerts.filter(a => a.expires > Date.now() - 864e5);
  setMode(state.profile.mode);
  renderProfile();
  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: 'geolocation' }).then(r => { if (r.state === 'granted') watchGps(); }).catch(() => {});
  }
}
