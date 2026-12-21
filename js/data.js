// Alert types, icons and sample data.
// To add a new kind of alert, add an entry to TYPES and an icon to ICONS.

// modes: which travellers get warned about it.
// barrier: true = can make a route impassable for a wheelchair (shown in red).
// ttlDays: how long an alert lives before it expires on its own.
// radius: metres; > 0 draws a zone on the map (e.g. magpies).
const TYPES = {
  lift:    { label: 'Lift / elevator out',       color: '#c92a2a', modes: ['wheelchair', 'walk', 'bike'], barrier: true,  ttlDays: 3 },
  ramp:    { label: 'Ramp or kerb cut blocked',  color: '#c92a2a', modes: ['wheelchair', 'bike'],         barrier: true,  ttlDays: 7 },
  closed:  { label: 'Footpath closed',           color: '#c92a2a', modes: ['wheelchair', 'walk', 'bike'], barrier: true,  ttlDays: 7 },
  toilet:  { label: 'Accessible toilet closed',  color: '#c92a2a', modes: ['wheelchair'],                 barrier: true,  ttlDays: 3 },
  works:   { label: 'Construction on footpath',  color: '#e8590c', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 14 },
  surface: { label: 'Broken or uneven surface',  color: '#e8590c', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 30 },
  magpie:  { label: 'Magpie swooping zone',      color: '#1c1c1c', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 42, radius: 150 },
  flood:   { label: 'Flooding or debris',        color: '#1971c2', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 2 },
  bikelane:{ label: 'Bike lane blocked',         color: '#1971c2', modes: ['bike'],                       barrier: false, ttlDays: 2 },
  other:   { label: 'Something else',            color: '#5c677d', modes: ['wheelchair', 'walk', 'bike'], barrier: false, ttlDays: 3 },
};

const MODES = { walk: 'Walking', bike: 'Bike', wheelchair: 'Wheelchair' };

// White line icons drawn on a coloured circle (24x24 viewBox).
const ICONS = {
  lift: '<rect x="6" y="3" width="12" height="18" rx="1.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 6l3 4H9zM12 18l-3-4h6z" fill="#fff"/>',
  ramp: '<path d="M3 19h18V8z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M4 4l16 16" stroke="#fff" stroke-width="2"/>',
  closed: '<circle cx="12" cy="12" r="8" fill="none" stroke="#fff" stroke-width="2"/><path d="M7 12h10" stroke="#fff" stroke-width="3"/>',
  toilet: '<text x="12" y="16.5" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="11" fill="#fff">WC</text>',
  works: '<path d="M12 3l7 17H5z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M9 12h6M8 16h8" stroke="#fff" stroke-width="2"/>',
  surface: '<path d="M3 17l4-4 3 3 4-6 3 3 4-4" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>',
  magpie: '<path d="M2 13c3 0 5-4 9-4 2 0 3 .6 4 1.6L21 9l-3.5 3.5c0 3-2.6 5.5-6 5.5H8l-3 2.5V16c-1.5-.5-2.5-1.6-3-3z" fill="#fff"/><path d="M8 13l5-1" stroke="#1c1c1c" stroke-width="1.5"/><circle cx="15.6" cy="11" r="1" fill="#1c1c1c"/>',
  flood: '<path d="M3 9c3-2 6 2 9 0s6 2 9 0M3 14c3-2 6 2 9 0s6 2 9 0M3 19c3-2 6 2 9 0s6 2 9 0" fill="none" stroke="#fff" stroke-width="2"/>',
  bikelane: '<circle cx="6.5" cy="15" r="3.5" fill="none" stroke="#fff" stroke-width="2"/><circle cx="17.5" cy="15" r="3.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M6.5 15l4-6h5l2 6M9 7h3" fill="none" stroke="#fff" stroke-width="2"/>',
  other: '<path d="M12 5v9" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="18.5" r="1.8" fill="#fff"/>',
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
