// The map's look: our own clean style on OpenFreeMap data, in a dark and a light version.
// Roads and footpaths are drawn at (slightly bolder than) real width, so they stay solid from
// the overview right down to the street-level view.
const MapStyle = (() => {
  const COLOURS = {
    dark: {
      bg: '#171c2c', built: '#1b2133', park: '#1c3b35', wood: '#1a352f', pitch: '#22483f', sand: '#3a3a35', water: '#1b4272', special: '#232a42',
      building: '#2b334d', building3d: '#39435f', edge: '#0d111c',
      service: '#2c3550', minor: '#3a4566', mid: '#4a5780', major: '#61709c', motorway: '#8f86c9', rail: '#5a6078',
      path: '#9298a6', pathEdge: '#10131c', plaza: '#343946',
      text: '#dfe5fa', soft: '#a7b1d1', pathText: '#c3c8d4', waterText: '#8fc1f5', halo: '#121624',
      route: '#2f8bff', routeEdge: '#ffffff', sky: '#0c1326', horizon: '#2c3f6e',
    },
    light: {
      bg: '#f2f4f9', built: '#eceff6', park: '#cdebd0', wood: '#bfe2c4', pitch: '#b9dfbf', sand: '#f5ecc8', water: '#a5d3fb', special: '#e9e6f4',
      building: '#dde2ee', building3d: '#d3daea', edge: '#b3bdd3',
      service: '#ffffff', minor: '#ffffff', mid: '#fff3cf', major: '#ffe29a', motorway: '#ffc978', rail: '#a9b0c4',
      path: '#6b7180', pathEdge: '#ffffff', plaza: '#d9dce3',
      text: '#2b2f45', soft: '#59607e', pathText: '#4a5060', waterText: '#2d6ba6', halo: '#ffffff',
      route: '#0a5cff', routeEdge: '#ffffff', sky: '#6fb7ff', horizon: '#e6f2ff',
    },
  };

  // Line width for something `m` metres wide. From zoom 16 it scales with the ground (base 2);
  // further out it thins to `far` px at zoom 12. `extra` px are added for the outline.
  const PX_PER_M_22 = 64.6;   // pixels per metre at zoom 22, around latitude -34
  const width = (m, far, extra = 0) => ['interpolate', ['exponential', 2], ['zoom'], 8, far * 0.3 + extra * 0.3, 12, far + extra * 0.6,
    16, Math.max(m * PX_PER_M_22 / 64, far * 2) + extra, 22, m * PX_PER_M_22 + extra * 8];

  // Small things fade in as you zoom in, and out again, instead of popping. The map data itself
  // only has footpaths from zoom 14, so they start there fully see-through.
  const fade = (z, full = 1, over = 1) => ['interpolate', ['linear'], ['zoom'], z, 0, z + over, full];
  const ROADS = [   // drawn in this order, small to large: [name, classes, metres, px at zoom 12, first zoom]
    ['service', ['service', 'track'], 4.5, 0.4, 14],
    ['minor', ['minor', 'busway'], 9, 0.8, 12],
    ['mid', ['tertiary', 'secondary'], 12, 2, 8],
    ['major', ['primary', 'trunk'], 14, 2.6, 6],
    ['motorway', ['motorway'], 16, 3.2, 5],
  ];
  const isClass = list => ['match', ['get', 'class'], list, true, false];
  const isLine = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
  const isArea = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
  const ROUND = { 'line-cap': 'round', 'line-join': 'round' };
  const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name']];
  const HIDE_POI = ['park', 'garden', 'florist', 'shelter', 'picnic_site', 'grass', 'nature_reserve'];   // clutter
  const POI = ['bus', 'railway', 'hospital', 'school', 'toilets', 'shop', 'grocery', 'cafe', 'restaurant', 'fast_food', 'pharmacy', 'doctors',
    'library', 'playground', 'post', 'police', 'bank', 'town_hall', 'drinking_water', 'swimming', 'place_of_worship', 'ferry', 'entrance'];

  function build(theme) {
    const c = COLOURS[theme], tiles = 'openmaptiles';
    const fill = (id, layer, colour, filter, more = {}) => ({ id, type: 'fill', source: tiles, 'source-layer': layer, ...(filter && { filter }), paint: { 'fill-color': colour }, ...more });
    const line = (id, layer, colour, w, filter, more = {}) => ({ id, type: 'line', source: tiles, 'source-layer': layer, ...(filter && { filter }), layout: ROUND, paint: { 'line-color': colour, 'line-width': w }, ...more });
    const text = (id, layer, colour, filter, layout, more = {}) => ({ id, type: 'symbol', source: tiles, 'source-layer': layer, ...(filter && { filter }),
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-max-width': 8, ...layout },
      paint: { 'text-color': colour, 'text-halo-color': c.halo, 'text-halo-width': 1.8 }, ...more });
    const faded = (colour, w, z) => ({ paint: { 'line-color': colour, 'line-width': w, 'line-opacity': fade(z) } });
    const onRoad = (classes, tunnel) => ['all', isLine, isClass(classes), [tunnel ? '==' : '!=', ['get', 'brunnel'], 'tunnel']];
    const path = ['all', isLine, isClass(['path', 'pedestrian']), ['!=', ['get', 'subclass'], 'corridor']];
    const steps = ['==', ['get', 'subclass'], 'steps'];

    return {
      version: 8, name: 'Heads Up! ' + theme,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
      sources: { [tiles]: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
      sky: { 'sky-color': c.sky, 'horizon-color': c.horizon, 'fog-color': c.horizon, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 },
      light: { anchor: 'map', intensity: theme === 'dark' ? 0.25 : 0.35 },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
        fill('built', 'landuse', c.built, isClass(['residential', 'commercial', 'retail', 'industrial'])),
        fill('special', 'landuse', c.special, isClass(['school', 'hospital', 'university', 'college'])),
        fill('grass', 'landcover', c.park, isClass(['grass', 'wetland'])),
        fill('wood', 'landcover', c.wood, isClass(['wood'])),
        fill('sand', 'landcover', c.sand, isClass(['sand'])),
        fill('park', 'park', c.park, isArea),
        fill('pitch', 'landuse', c.pitch, isClass(['pitch', 'track', 'playground', 'cemetery'])),
        line('waterway', 'waterway', c.water, width(3, 0.8), ['!=', ['get', 'brunnel'], 'tunnel']),
        fill('water', 'water', c.water, ['!=', ['get', 'brunnel'], 'tunnel']),
        fill('plaza', 'transportation', c.plaza, isArea),
        ...ROADS.map(([n, k, m, far, z]) => line('tunnel-' + n, 'transportation', c[n], width(m, far), onRoad(k, true), { minzoom: z, paint: { 'line-color': c[n], 'line-width': width(m, far), 'line-opacity': 0.35 } })),
        line('rail', 'transportation', c.rail, width(1.6, 0.8), ['all', isLine, isClass(['rail', 'transit'])], { layout: {}, minzoom: 11 }),
        // All outlines first, then all roads, so junctions join up cleanly.
        ...ROADS.map(([n, k, m, far, z]) => line('edge-' + n, 'transportation', c.edge, width(m, far, 2), onRoad(k), { minzoom: z, ...faded(c.edge, width(m, far, 2), z) })),
        ...ROADS.map(([n, k, m, far, z]) => line('road-' + n, 'transportation', c[n], width(m, far), onRoad(k), { minzoom: z, ...faded(c[n], width(m, far), z) })),
        // Footpaths: one solid grey line, like concrete. Stairs get a stepped pattern so they read as stairs.
        line('path-edge', 'transportation', c.pathEdge, width(2.6, 0.6, 1.6), path, { minzoom: 14, ...faded(c.pathEdge, width(2.6, 0.6, 1.6), 14) }),
        line('path', 'transportation', c.path, width(2.6, 0.6), ['all', path, ['!', steps]], { minzoom: 14, ...faded(c.path, width(2.6, 0.6), 14) }),
        line('stairs', 'transportation', c.path, width(2.6, 0.6), ['all', path, steps], { minzoom: 14, layout: {}, paint: { 'line-color': c.path, 'line-width': width(2.6, 0.6), 'line-dasharray': [0.35, 0.25], 'line-opacity': fade(14) } }),
        fill('building', 'building', c.building, null, { minzoom: 14, paint: { 'fill-color': c.building, 'fill-opacity': fade(14) } }),
        { id: 'building-3d', type: 'fill-extrusion', source: tiles, 'source-layer': 'building', minzoom: 15, filter: ['!', ['has', 'hide_3d']],
          paint: { 'fill-extrusion-color': c.building3d, 'fill-extrusion-height': ['get', 'render_height'], 'fill-extrusion-base': ['get', 'render_min_height'], 'fill-extrusion-opacity': fade(15, 0.85) } },
        line('border', 'boundary', c.soft, 1, ['all', ['<=', ['coalesce', ['get', 'admin_level'], 99], 4], ['!=', ['get', 'maritime'], 1]], { maxzoom: 12, paint: { 'line-color': c.soft, 'line-opacity': 0.4, 'line-dasharray': [3, 2] } }),
        text('name-water', 'water_name', c.waterText, null, { 'text-font': ['Noto Sans Italic'] }, { minzoom: 12 }),
        text('name-path', 'transportation_name', c.pathText, isClass(['path']), { 'symbol-placement': 'line', 'text-pitch-alignment': 'viewport', 'text-size': 12 }, { minzoom: 16 }),
        text('name-minor', 'transportation_name', c.text, isClass(['minor', 'service', 'track']), { 'symbol-placement': 'line', 'text-pitch-alignment': 'viewport', 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 12, 18, 16, 20, 12] }, { minzoom: 15 }),
        text('name-major', 'transportation_name', c.text, isClass(['primary', 'secondary', 'tertiary', 'trunk', 'motorway']), { 'symbol-placement': 'line', 'text-pitch-alignment': 'viewport', 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 18, 17, 20, 12] }, { minzoom: 12.5 }),
        text('poi', 'poi', c.soft, ['all', ['match', ['get', 'class'], POI, true, false], ['!', ['match', ['get', 'subclass'], HIDE_POI, true, false]],
          ['any', ['match', ['get', 'class'], ['bus', 'railway', 'toilets', 'ferry'], true, false], ['<', ['coalesce', ['get', 'rank'], 99], 15]]],
          { 'icon-image': ['get', 'class'], 'icon-size': 0.8, 'text-anchor': 'top', 'text-offset': [0, 0.8], 'text-size': 11.5, 'text-optional': true, 'text-font': ['Noto Sans Regular'] }, { minzoom: 16 }),
        text('name-place', 'place', c.text, isClass(['suburb', 'village', 'town', 'neighbourhood', 'quarter', 'hamlet']), { 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 15, 16] }, { minzoom: 9, maxzoom: 16 }),
        text('name-city', 'place', c.text, isClass(['city', 'state', 'country']), { 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 12, 11, 20] }, { maxzoom: 13 }),
      ],
    };
  }
  return { build, COLOURS };
})();
