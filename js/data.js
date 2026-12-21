// Report types and sample data. These five are the only types users can report.

// emoji: shown in the alert bubble.  bg: soft bubble colour.
// modes: which travellers get warned about it.
// barrier: true = can make a route impassable (routes try to avoid these).
// photo: true = the reporter can attach a photo.
// subtypes: a second step in the report picker; the choice is saved as the sub-type.
// notThereOnly: other users only get "Not there" (no "Still there"/"Fixed"), and it never
//   expires on its own. Every other type gets "Still there"/"Fixed" and expires after
//   STALE_DAYS without a "Still there".
const ALL = ['wheelchair', 'walk', 'bike'];
const ESCALATOR = '<svg viewBox="0 0 24 24"><path d="M3 19h4l9-11h5" fill="none" stroke="#2b2f45" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9" cy="5.5" r="2" fill="#2b2f45"/><path d="M9 9v4.5" stroke="#2b2f45" stroke-width="2.4" stroke-linecap="round"/></svg>';
const TYPES = {
  hazard:    { label: 'Hazard',                  emoji: '⚠️', bg: '#fff0cc', modes: ALL, barrier: false, photo: true },
  lift:      { label: 'Lift out of order',       emoji: '🛗', bg: '#ffe1e1', modes: ALL, barrier: true },
  blocked:   { label: 'Footpath blocked',        emoji: '⛔', bg: '#ffe1e1', modes: ALL, barrier: true,
               subtypes: { hazard: { label: 'Hazard', emoji: '⚠️' }, cars: { label: 'Cars', emoji: '🚗' }, roadworks: { label: 'Roadworks', emoji: '🚧' } } },
  surface:   { label: 'Steep or uneven surface', emoji: '🕳️', bg: '#fff0cc', modes: ALL, barrier: false, notThereOnly: true },
  escalator: { label: 'Escalator out of order',  emoji: ESCALATOR, bg: '#ffe1e1', modes: ALL, barrier: false },
};
const REMOVE_AFTER = 3;   // different users pressing "Fixed" (or "Not there") removes a report
const STALE_DAYS = 7;     // no "Still there" for this long: the report expires

const MODES = {
  walk:       { label: 'Walking',    emoji: '🚶', speed: 1.3 },  // metres per second, for arrival times
  bike:       { label: 'Bike',       emoji: '🚲', speed: 4.5 },
  wheelchair: { label: 'Wheelchair', emoji: '🧑‍🦽', speed: 1.0 },
};

// Map starts here until the device shares its location (Gregory Hills NSW).
const DEFAULT_CENTRE = [-34.0300, 150.7700];

// Sample reports so the map isn't empty on first open. Reporter ID 'sample'.
// Positions are approximate examples, not real reports.
function sampleAlerts() {
  const now = Date.now(), day = 864e5;
  const mk = (type, sub, lat, lng, note, ageDays) => ({
    id: 'sample-' + type + '-' + lat, type, sub, note, lat, lng,
    created: now - ageDays * day, lastStillThere: now - ageDays * day,
    by: 'sample', byName: 'Sample', stillThere: 0, fixed: 0, notThere: 0, responders: {}, source: 'sample',
  });
  return [
    mk('lift',      null,        -34.0288, 150.7712, 'Lift from the car park to the shops is out of order. Use the ramp at the other entrance.', 0.5),
    mk('blocked',   'roadworks', -34.0312, 150.7676, 'Footpath fenced off for new house build, cross to the other side.', 1),
    mk('blocked',   'cars',      -34.0298, 150.7742, 'Ute parked across the footpath and kerb ramp.', 0.1),
    mk('hazard',    null,        -34.0276, 150.7684, 'Broken glass across the path.', 0.2),
    mk('surface',   null,        -34.0320, 150.7695, 'Cracked concrete slab sticking up about 3 cm.', 6),
    mk('escalator', null,        -34.0294, 150.7722, 'Up escalator stopped, lift is working.', 0.3),
  ];
}

// A short loop through the sample alerts, used by "Simulate a trip".
const SIM_ROUTE = [
  [-34.0262, 150.7700], [-34.0272, 150.7690], [-34.0285, 150.7700], [-34.0300, 150.7690],
  [-34.0310, 150.7680], [-34.0325, 150.7700], [-34.0335, 150.7722], [-34.0315, 150.7740],
  [-34.0300, 150.7748], [-34.0290, 150.7730], [-34.0280, 150.7718], [-34.0268, 150.7725],
];
