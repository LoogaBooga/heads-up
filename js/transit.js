// Bus, train, tram and ferry timetables and trips, from Transitous (api.transitous.org): a free,
// volunteer-run service that gathers the timetables operators publish (GTFS) and their live updates
// (GTFS-Realtime). No key needed. Everything is turned into our own simple shapes here, so swapping in
// another service later only means changing this file. Times are milliseconds, like Date.now().
const Transit = (() => {
  const API = 'https://api.transitous.org/api/';
  const RAIL = ['RAIL', 'HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_FAST_RAIL', 'REGIONAL_RAIL', 'SUBURBAN', 'SUBWAY', 'METRO'];
  const KINDS = { train: { label: 'Train', colour: '#f37021' }, bus: { label: 'Bus', colour: '#009ed7' }, tram: { label: 'Light rail', colour: '#d3202e' },
    ferry: { label: 'Ferry', colour: '#3f8f3a' }, other: { label: 'Service', colour: '#5a6078' } };
  const kind = mode => RAIL.includes(mode) ? 'train' : mode === 'BUS' || mode === 'COACH' ? 'bus' : mode === 'TRAM' || mode === 'CABLE_CAR' ? 'tram' : mode === 'FERRY' ? 'ferry' : 'other';

  const get = (path, params) => Geo.getJSON(API + path + '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)), 20000);
  const ms = t => t ? Date.parse(t) : null;
  const at = p => p.join(',');
  // Route colours come from the operator. Only accept a plain hex colour, and pick black or white text to suit.
  function colours(hex, k) {
    const bg = /^[0-9a-f]{6}$/i.test(hex || '') ? '#' + hex : KINDS[k].colour;
    const [r, g, b] = [1, 3, 5].map(i => parseInt(bg.slice(i, i + 2), 16));
    return { bg, ink: r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#14182a' : '#ffffff' };
  }
  const line = x => x.routeShortName || x.displayName || x.routeLongName || KINDS[kind(x.mode)].label;
  // Only a yes means anything: "not accessible" is also what comes back when the operator didn't say
  // (all the Sydney suburban trains, for one), so that counts as not confirmed.
  const step = x => x.wheelchairAccessible === 'ACCESSIBLE';
  // "Leppington Station, Stand A" -> the station, and which stand.
  const STAND = /,?\s+((?:Stand|Platform|Wharf|Side)\s+\w+)$/i;
  const place = name => name.replace(STAND, ''), stand = s => s.track || s.scheduledTrack || s.name?.match(STAND)?.[1] || '';

  // Stops and stations around a point, nearest first. Platforms of one station are shown as one.
  async function nearby(p, radius = 1000) {
    const dy = radius / 111195, dx = dy / Math.cos(p[0] * Math.PI / 180);
    const list = await get('v1/map/stops', { min: at([p[0] - dy, p[1] - dx]), max: at([p[0] + dy, p[1] + dx]) });
    return group(list.map(s => ({ id: s.parentId || s.stopId, name: s.name, lat: s.lat, lng: s.lon, kinds: (s.modes || []).map(kind) })), p).filter(s => s.away <= radius);
  }
  // Find a stop or station anywhere by name. Matching names nearest you come first.
  async function find(text, p) {
    const list = await get('v1/geocode', { text, type: 'STOP', place: at(p), placeBias: 5 });
    return group(list.filter(s => s.type === 'STOP').map(s => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lon, kinds: (s.modes || []).map(kind) })), p).filter(s => s.away < 1.5e6)
      .map(s => ({ ...s, hit: Geo.matches(text, { name: s.name, detail: '' }) })).sort((a, b) => b.hit - a.hit || a.away - b.away);
  }
  function group(list, p) {
    const out = new Map();
    for (const s of list) {
      if (!s.id) continue;
      const plain = s.name === place(s.name);   // the station itself, not one stand: its times cover them all
      s.name = place(s.name); s.away = Geo.metres(p, [s.lat, s.lng]);
      const same = [...out.values()].find(x => x.id === s.id || x.name === s.name && Geo.metres([x.lat, x.lng], [s.lat, s.lng]) < 300);
      if (same && plain && !same.plain) { same.id = s.id; same.plain = true; }
      if (!same) { s.plain = plain; s.kinds = [...new Set(s.kinds)]; out.set(s.id, s); continue; }
      same.kinds = [...new Set([...same.kinds, ...s.kinds])];
      if (s.away < same.away) Object.assign(same, { away: s.away, lat: s.lat, lng: s.lng });
    }
    return [...out.values()].sort((a, b) => a.away - b.away);
  }

  // The next departures from a stop.
  async function departures(stopId, n = 20) {
    const d = await get('v5/stoptimes', { stopId, n });
    return d.stopTimes.filter(s => s.pickupDropoffType !== 'NOT_ALLOWED' || s.cancelled).map(s => {
      const k = kind(s.mode);
      return { kind: k, name: line(s), to: s.headsign || s.tripTo?.name || '', ...colours(s.routeColor, k), tripId: s.tripId,
        time: ms(s.place.departure || s.place.scheduledDeparture), planned: ms(s.place.scheduledDeparture || s.place.departure), live: !!s.realTime,
        cancelled: !!(s.cancelled || s.tripCancelled), platform: stand(s.place), tz: s.place.tz, step: step(s) };
    }).filter(s => s.time);
  }

  const stop = s => ({ id: s.stopId, name: s.name, lat: s.lat, lng: s.lon, tz: s.tz, platform: s.track || s.scheduledTrack || '', cancelled: !!s.cancelled,
    arrive: ms(s.arrival || s.scheduledArrival), leave: ms(s.departure || s.scheduledDeparture),
    plannedArrive: ms(s.scheduledArrival || s.arrival), plannedLeave: ms(s.scheduledDeparture || s.departure) });
  function leg(l) {
    const from = stop(l.from), to = stop(l.to), g = l.legGeometry;
    const path = g?.points ? Geo.decode(g.points, g.precision) : [];
    const base = { from, to, start: ms(l.startTime), end: ms(l.endTime), line: path.length > 1 ? path : [[from.lat, from.lng], [to.lat, to.lng]] };
    if (l.mode === 'WALK') return { ...base, walk: true, metres: l.distance ?? Geo.metres([from.lat, from.lng], [to.lat, to.lng]) };
    const k = kind(l.mode);
    return { ...base, kind: k, name: line(l), towards: l.headsign || l.tripTo?.name || '', ...colours(l.routeColor, k), tripId: l.tripId, live: !!l.realTime, cancelled: !!l.cancelled,
      step: step(l), stops: [from, ...(l.intermediateStops || []).map(stop), to], alerts: [...new Set((l.alerts || []).map(a => a.headerText).filter(Boolean))] };
  }

  // Ways to get there by public transport. later: the page from a previous answer, for later trips.
  async function plan(from, to, mode, later) {
    const d = await get('v5/plan', { fromPlace: at(from), toPlace: at(to), numItineraries: 4, directModes: '', pageCursor: later,
      pedestrianProfile: mode === 'wheelchair' ? 'WHEELCHAIR' : 'FOOT', maxPreTransitTime: 1500, maxPostTransitTime: 1500 });
    const trips = d.itineraries.map(i => ({ start: ms(i.startTime), end: ms(i.endTime), changes: i.transfers, legs: i.legs.map(leg) })).filter(t => t.legs.some(l => !l.walk));
    return { trips, later: d.nextPageCursor };
  }
  // One run of a service: every stop, with its times. whole: also what the same vehicle does before and
  // after it, for trips where you stay on board as it changes to another line.
  async function trip(tripId, whole = false) {
    const d = await get('v5/trip', { tripId, joinInterlinedLegs: whole }), rides = d.legs.filter(l => l.mode !== 'WALK');
    return leg(rides.find(l => l.tripId === tripId) || rides[0]);
  }
  // Newest times, platform and cancellations for a leg of your trip.
  async function refresh(l) {
    // A vehicle can call at the same stop many times a day, so go by the planned time as well.
    const t = await trip(l.tripId, true), same = (stop, k) => t.stops.filter(s => s.id === stop.id && s[k]).sort((a, b) => Math.abs(a[k] - stop[k]) - Math.abs(b[k] - stop[k]))[0];
    const f = same(l.from, 'plannedLeave'), o = same(l.to, 'plannedArrive');
    if (!f || !o) return;
    for (const [old, now] of [[l.from, f], [l.to, o]]) for (const k of ['arrive', 'leave', 'platform', 'cancelled']) if (now[k] != null) old[k] = now[k];
    l.live = t.live; l.cancelled = t.cancelled || f.cancelled || o.cancelled;
    l.start = f.leave || l.start; l.end = o.arrive || l.end;
  }
  return { KINDS, nearby, find, departures, plan, trip, refresh };
})();
