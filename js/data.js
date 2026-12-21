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

// Map starts here until the device shares its location (Brisbane CBD).
const DEFAULT_CENTRE = [-27.4705, 153.0260];

// Sample alerts so the map isn't empty on first open. Marked source: 'sample'.
function sampleAlerts() {
  const now = Date.now(), day = 864e5;
  const mk = (type, lat, lng, note, ageDays) => ({
    id: 'sample-' + type + '-' + lat, type, lat, lng, note,
    created: now - ageDays * day,
    expires: now - ageDays * day + TYPES[type].ttlDays * day,
    up: 1, down: 0, source: 'sample', by: 'Sample',
  });
  return [
    mk('lift',    -27.4659, 153.0262, 'Lift between street level and platform 4 out of order. Nearest step-free entry is on Ann St.', 0.5),
    mk('closed',  -27.4693, 153.0236, 'Footpath fenced off for crane works, cross to the other side.', 1),
    mk('works',   -27.4722, 153.0275, 'Narrowed to about 80 cm next to scaffolding.', 2),
    mk('magpie',  -27.4748, 153.0233, 'Swooping near the big fig tree, mostly mornings.', 3),
    mk('ramp',    -27.4710, 153.0300, 'Kerb ramp blocked by a parked delivery van.', 0.1),
    mk('toilet',  -27.4685, 153.0302, 'Accessible toilet locked, sign says cleaning.', 0.3),
    mk('surface', -27.4733, 153.0245, 'Tree roots have lifted the pavers.', 6),
    mk('bikelane',-27.4767, 153.0280, 'Bins out across the bike lane.', 0.2),
  ];
}

// A short loop through the sample alerts, used by "Simulate a trip".
const SIM_ROUTE = [
  [-27.4655, 153.0255], [-27.4668, 153.0262], [-27.4685, 153.0270], [-27.4692, 153.0240],
  [-27.4705, 153.0250], [-27.4720, 153.0270], [-27.4735, 153.0250], [-27.4748, 153.0236],
  [-27.4760, 153.0255], [-27.4766, 153.0278], [-27.4740, 153.0295], [-27.4712, 153.0298],
];
