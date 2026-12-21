// Alert types and sample data.
// To add a new kind of alert, add an entry to TYPES.

// emoji: shown in the alert bubble.  bg: soft bubble colour.
// modes: which travellers get warned about it.
// barrier: true = can make a route impassable (routes try to avoid these).
// ttlDays: how long an alert lives before it expires on its own.
// radius: metres; > 0 draws a zone on the map (e.g. magpies).
const TYPES = {
  lift:    { label: 'Lift out of order',         emoji: '🛗', bg: '#ffe1e1', modes: ['wheelchair', 'walk', 'bike'], barrier: true,  ttlDays: 3 },
  ramp:    { label: 'Ramp or kerb cut blocked',  emoji: '♿', bg: '#ffe1e1', modes: ['wheelchair', 'bike'],         barrier: true,  ttlDays: 7 },
  closed:  { label: 'Footpath closed',           emoji: '⛔', bg: '#ffe1e1', modes: ['wheelchair', 'walk', 'bike'], barrier: true,  ttlDays: 7 },
  toilet:  { label: 'Accessible toilet closed',  emoji: '🚻', bg: '#ffe1e1', modes: ['wheelchair'],                 barrier: false, ttlDays: 3 },
  works:   { label: 'Construction on footpath',  emoji: '🚧', bg: '#fff0cc', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 14 },
  surface: { label: 'Broken or uneven path',     emoji: '🕳️', bg: '#fff0cc', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 30 },
  magpie:  { label: 'Magpie swooping zone',      emoji: '🐦', bg: '#ece6ff', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 42, radius: 150 },
  flood:   { label: 'Flooding or debris',        emoji: '💧', bg: '#dcefff', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 2 },
  bikelane:{ label: 'Bike path blocked',         emoji: '🚲', bg: '#dcefff', modes: ['bike'],                       barrier: false, ttlDays: 2 },
  other:   { label: 'Something else',            emoji: '❗', bg: '#eef0f6', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 3 },
};

const MODES = {
  walk:       { label: 'Walking',    emoji: '🚶', speed: 1.3 },  // metres per second, for arrival times
  bike:       { label: 'Bike',       emoji: '🚲', speed: 4.5 },
  wheelchair: { label: 'Wheelchair', emoji: '🧑‍🦽', speed: 1.0 },
};

// Map starts here until the device shares its location (Gregory Hills NSW).
const DEFAULT_CENTRE = [-34.0300, 150.7700];

// Sample alerts so the map isn't empty on first open. Marked source: 'sample'.
// Positions are approximate examples, not real reports.
function sampleAlerts() {
  const now = Date.now(), day = 864e5;
  const mk = (type, lat, lng, note, ageDays) => ({
    id: 'sample-' + type + '-' + lat, type, lat, lng, note,
    created: now - ageDays * day,
    expires: now - ageDays * day + TYPES[type].ttlDays * day,
    up: 1, down: 0, source: 'sample', by: 'Sample',
  });
  return [
    mk('lift',    -34.0288, 150.7712, 'Lift from the car park to the shops is out of order. Use the ramp at the other entrance.', 0.5),
    mk('closed',  -34.0312, 150.7676, 'Footpath fenced off for new house build, cross to the other side.', 1),
    mk('works',   -34.0276, 150.7684, 'Driveway works, path narrowed to about 80 cm.', 2),
    mk('magpie',  -34.0330, 150.7720, 'Swooping near the park trees, mostly mornings.', 3),
    mk('ramp',    -34.0298, 150.7742, 'Kerb ramp blocked by a parked ute.', 0.1),
    mk('toilet',  -34.0294, 150.7722, 'Accessible toilet locked, sign says cleaning.', 0.3),
    mk('surface', -34.0320, 150.7695, 'Cracked concrete slab sticking up about 3 cm.', 6),
    mk('bikelane',-34.0265, 150.7720, 'Bins out across the shared path.', 0.2),
  ];
}

// A short loop through the sample alerts, used by "Simulate a trip".
const SIM_ROUTE = [
  [-34.0262, 150.7700], [-34.0272, 150.7690], [-34.0285, 150.7700], [-34.0300, 150.7690],
  [-34.0310, 150.7680], [-34.0325, 150.7700], [-34.0335, 150.7722], [-34.0315, 150.7740],
  [-34.0300, 150.7748], [-34.0290, 150.7730], [-34.0280, 150.7718], [-34.0268, 150.7725],
];
