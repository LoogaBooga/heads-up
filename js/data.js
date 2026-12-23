// Report types and sample data. The first five are the only types users can report;
// 'custom' is for admins, who write their own title and pick the icon.

// icon: picture in the alert bubble (see icons.js).  bg: soft bubble colour.
// modes: which travellers get warned about it.
// barrier: true = can make a route impassable (routes try to avoid these).
// photo: true = the reporter can attach a photo.
// subtypes: a second step in the report picker; the choice is saved as the sub-type.
// notThereOnly: other users only get "Not there" (no "Still there"), and it never expires
//   on its own. Every other type gets "Still there"/"Not there" and expires after
//   STALE_DAYS without a "Still there".
const ALL = ['wheelchair', 'walk', 'bike'];
const TYPES = {
  hazard:    { label: 'Hazard',                  icon: 'hazard',    bg: '#fff0cc', modes: ALL, barrier: false, photo: true },
  lift:      { label: 'Lift out of order',       icon: 'lift',      bg: '#ffe1e1', modes: ALL, barrier: true },
  blocked:   { label: 'Footpath blocked',        icon: 'blocked',   bg: '#ffe1e1', modes: ALL, barrier: true,
               subtypes: { hazard: { label: 'Hazard', icon: 'hazard' }, cars: { label: 'Cars', icon: 'cars' }, roadworks: { label: 'Roadworks', icon: 'roadworks' } } },
  surface:   { label: 'Steep or uneven surface', icon: 'surface',   bg: '#fff0cc', modes: ALL, barrier: false, notThereOnly: true },
  escalator: { label: 'Escalator out of order',  icon: 'escalator', bg: '#ffe1e1', modes: ALL, barrier: false },
  custom:    { label: 'Custom',                  icon: 'pencil',    bg: '#e3efff', modes: ALL, barrier: false, admin: true },
};
// Pictures an admin can choose for a custom report: our own icons (names from icons.js) or any emoji.
const CUSTOM_ICONS = ['noFootpath', 'stepsOnly', 'hazard', 'surface', 'roadworks', 'wheelchair', '🚸', '🚷', '🌳', '💡', '🐕', '💧'];
const REMOVE_AFTER = 3;   // different users pressing "Not there" removes a report
const WARN_RANGE = 100;     // metres: warn about reports this far ahead (over a minute's walk, about 20 seconds by bike)
const NOT_THERE_RANGE = 50; // metres: you must be this close to a report to say it's not there
const STALE_DAYS = 7;     // no "Still there" for this long: the report expires

const MODES = {
  walk:       { label: 'Walking',    icon: 'walk',       speed: 1.3 },  // metres per second, for arrival times
  bike:       { label: 'Bike',       icon: 'bike',       speed: 4.5 },
  wheelchair: { label: 'Wheelchair', icon: 'wheelchair', speed: 1.0 },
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
    by: 'sample', byName: 'Sample', stillThere: 0, notThere: 0, responders: {}, source: 'sample',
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
