// One set of hand-drawn icons used everywhere in the app (instead of emoji, which look
// different on every phone). All drawn on a 24x24 grid: soft fills, dark rounded outline.
// icon(name) returns an <svg> string. Icons drawn in currentColor take the text colour.
const ICON = (() => {
  const O = 'stroke="#2b2f45" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"';
  const C = 'stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" fill="none"';
  const P = {
    // Report types
    hazard: `<path d="M12 3.2 22 20H2Z" fill="#ffc93c" ${O}/><path d="M12 9.5v5" stroke="#2b2f45" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.2" fill="#2b2f45"/>`,
    lift: `<rect x="4" y="2.5" width="16" height="19" rx="3" fill="#dfe6f5" ${O}/><path d="M12 5.5v13" ${O}/><path d="M8 7.5l2.3 3H5.7z" fill="#0a5cff"/><path d="M16 16.5l-2.3-3h4.6z" fill="#ff6b6b"/>`,
    blocked: `<path d="M6 13v8M18 13v8" ${O} stroke-width="2"/><rect x="2.5" y="7" width="19" height="7" rx="2" fill="#fff"/><path d="M7 8 4.6 13M11.6 8 9.2 13M16.2 8 13.8 13M20.6 8l-2.4 5" stroke="#ff5a5a" stroke-width="2.4"/><rect x="2.5" y="7" width="19" height="7" rx="2" fill="none" ${O}/>`,
    surface: `<path d="M2 20.5 22 7v13.5Z" fill="#e8b877" ${O}/><path d="m14 12.5 1.4 2.2-1.2 1.6 1.4 2.4" fill="none" ${O} stroke-width="1.3"/><circle cx="8" cy="18.4" r="1" fill="#2b2f45"/>`,
    escalator: `<path d="M2.5 19.5h5l8.5-10h5.5" fill="none" stroke="#2b2f45" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 15.5h3.6l8.5-10h6.9" fill="none" stroke="#0a5cff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 19.5v-2.6h2.2v-2.6h2.2v-2.6h2.2" fill="none" ${O} stroke-width="1.2"/>`,
    // Footpath blocked: what's blocking it
    cars: `<path d="M3 15.8v-3.2l2.2-4.2c.3-.6.9-1 1.6-1h7.6c.6 0 1.2.3 1.5.8l2.6 3.5 2.4.6c.6.2 1 .7 1 1.3v2.2c0 .4-.3.7-.7.7H3.7c-.4 0-.7-.3-.7-.7Z" fill="#ff6b6b" ${O}/><path d="M7.2 11.2l1.3-2.6h3v2.6zM13.2 8.6h1.4l1.9 2.6h-3.3z" fill="#cfe6ff"/><circle cx="7.6" cy="16.8" r="2.3" fill="#2b2f45"/><circle cx="16.6" cy="16.8" r="2.3" fill="#2b2f45"/><circle cx="7.6" cy="16.8" r=".9" fill="#dfe6f5"/><circle cx="16.6" cy="16.8" r=".9" fill="#dfe6f5"/>`,
    roadworks: `<path d="M9.6 3.5h4.8l4.1 14.5h-13Z" fill="#ff8a3c" ${O}/><path d="M8.5 9h7M7.3 13.5h9.4" stroke="#fff" stroke-width="2.1"/><rect x="3.5" y="18" width="17" height="3" rx="1.2" fill="#ff8a3c" ${O}/>`,
    // Admin: places that may not be accessible, and custom reports
    noFootpath: `<path d="M8.5 21 10.6 3h2.8l2.1 18Z" fill="#8d97b5" ${O}/><path d="M12 6v2.4M12 11v2.6M12 16.4v2.4" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M3.2 21 7 3M20.8 21 17 3" fill="none" ${O} stroke-dasharray="2.4 2.8"/><path d="M4 4.5 20 19.5" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M4 4.5 20 19.5" stroke="#e23d3d" stroke-width="2.8" stroke-linecap="round"/>`,
    stepsOnly: `<path d="M2.5 20.5v-4h4.8v-4h4.8v-4h4.8v-4h4.6v16Z" fill="#ffc93c" ${O}/>`,
    pencil: `<path d="m4 20 1.2-4.8L16.4 4a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.8 18.8Z" fill="#ff8fb8" ${O}/><path d="m14.4 6 3.6 3.6" ${O}/>`,
    // Travel modes (blue)
    walk: `<g color="#0a5cff"><circle cx="13" cy="4.2" r="2.3" fill="currentColor"/><path d="M12.6 8.4 10.6 14l-3.1 5.6M10.9 13.7l3.6 2.4.9 4.4M12.4 8.6 8.8 10.8l-1 3.3M12.7 8.8l2.3 3.5 3 .9" ${C} stroke-width="2.4"/></g>`,
    bike: `<g color="#0a5cff"><circle cx="6" cy="16" r="3.8" ${C} stroke-width="2"/><circle cx="18" cy="16" r="3.8" ${C} stroke-width="2"/><path d="M6 16l3.8-7h6.4L18 16M9.8 9l3.2 7H6M14.6 6.5h2.6" ${C} stroke-width="2"/></g>`,
    wheelchair: `<g color="#0a5cff"><circle cx="9" cy="3.6" r="2.1" fill="currentColor"/><path d="M9 7.5v5.2h5.2l2.4 5.3h2.8M9 9.8h4.5" ${C} stroke-width="2.4"/><path d="M6 12.3a5.3 5.3 0 1 0 7.6 6.2" ${C} stroke-width="2.2"/></g>`,
    // Tabs and buttons
    map: `<path d="M3 6.2 8.5 4l7 2.2L21 4v13.8L15.5 20l-7-2.2L3 20Z" fill="#bfe3c8" ${O}/><path d="M8.5 4v13.8M15.5 6.2V20" ${O}/><circle cx="12" cy="11" r="1.8" fill="#ff6b6b"/>`,
    bell: `<path d="M6 16.5v-5.2a6 6 0 0 1 12 0v5.2l1.5 2h-15Z" fill="#ffc93c" ${O}/><path d="M10 20.3a2 2 0 0 0 4 0" fill="none" ${O}/><path d="M12 3.5v1.8" ${O}/>`,
    eyes: `<path d="M2 12c3-5.4 6.4-7.5 10-7.5S19 6.6 22 12c-3 5.4-6.4 7.5-10 7.5S5 17.4 2 12Z" fill="#fff" ${O}/><circle cx="12" cy="12" r="3.9" fill="#0a5cff" ${O}/><circle cx="12" cy="12" r="1.3" fill="#fff"/>`,
    face: `<circle cx="12" cy="12" r="9" fill="#ffd9a8" ${O}/><circle cx="9" cy="10.8" r="1.15" fill="#2b2f45"/><circle cx="15" cy="10.8" r="1.15" fill="#2b2f45"/><path d="M8.6 14.4c1.8 2 5 2 6.8 0" fill="none" ${O}/>`,
    city: `<path d="M3 20.5V9.5l5.5-3.2 5.5 3.2v11Z" fill="#dfe6f5" ${O}/><path d="M14 20.5v-8.2l3.5-2.3 3.5 2.3v8.2Z" fill="#a9c1ff" ${O}/><path d="M6.3 12h1.4M9.3 12h1.4M6.3 15.5h1.4M9.3 15.5h1.4M16.8 14.5h1.4" stroke="#2b2f45" stroke-width="1.4" stroke-linecap="round"/><path d="M2 20.5h20" ${O}/>`,
    search: `<circle cx="10.5" cy="10.5" r="6" ${C} stroke-width="2.6"/><path d="m15.2 15.2 4.8 4.8" ${C} stroke-width="2.8"/>`,
    locate: `<path d="M19.4 4.6 5 10.7l6.1 2.2 2.2 6.1Z" fill="currentColor" stroke="currentColor" stroke-width="3.6" stroke-linejoin="round"/><path d="M17.2 6.4 8.4 10.2" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round"/>`,
    sound: `<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" ${C} stroke-width="2"/>`,
    muted: `<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="m16 9.5 5 5m0-5-5 5" ${C} stroke-width="2.2"/>`,
    clock: `<circle cx="12" cy="12" r="8.5" ${C} stroke-width="2"/><path d="M12 7.5V12l3 2" ${C} stroke-width="2"/>`,
    stillThere: `<circle cx="12" cy="12" r="9" fill="#c8f0d8" ${O}/><path d="m7.6 12.4 3 3 5.8-6.3" fill="none" stroke="#1f7a4d" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    notThere: `<circle cx="12" cy="12" r="9" fill="#ffe1e1" ${O}/><path d="m8.7 8.7 6.6 6.6m0-6.6-6.6 6.6" stroke="#d63c3c" stroke-width="2.4" stroke-linecap="round"/>`,
    // Turn-by-turn (white, on the blue card). 'turn' is rotated for each direction.
    turn: `<path d="M12 4.6 5.6 11.2h4.2v8.2h4.4v-8.2h4.2Z" fill="currentColor" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round"/>`,
    uturn: `<path d="M8 21V9.5a4.5 4.5 0 0 1 9 0V14" ${C} stroke-width="4.4"/><path d="M13.8 13.6 17 17.6l3.2-4Z" fill="currentColor" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>`,
    roundabout: `<circle cx="12" cy="9.5" r="4.8" ${C} stroke-width="3.8"/><path d="M12 14.3V21" ${C} stroke-width="3.8"/><path d="M15 3.2 18 5.2l-3.2 1.8Z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`,
    arrive: `<path d="M6 20.5V4" ${C} stroke-width="3.6"/><path d="M6.5 4.5h11l-2.4 3.5 2.4 3.5h-11Z" fill="currentColor" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>`,
    stairs: `<path d="M3 20h5v-5h5v-5h5V5h3" ${C} stroke-width="4"/>`,
    // Public transport
    train: `<path d="M8 18.5 5.5 21.5M16 18.5l2.5 3" ${O}/><rect x="5" y="2.5" width="14" height="16" rx="4" fill="#ff9a5c" ${O}/><path d="M7.5 6.5h9v5h-9Z" fill="#cfe6ff" ${O}/><circle cx="8.7" cy="15" r="1.2" fill="#fff"/><circle cx="15.3" cy="15" r="1.2" fill="#fff"/>`,
    bus: `<path d="M7 18.5v2.2M17 18.5v2.2" ${O} stroke-width="3"/><rect x="4" y="3" width="16" height="15.5" rx="3.2" fill="#5cc4f2" ${O}/><path d="M6.5 7h11v5.5h-11Z" fill="#fff" ${O}/><circle cx="7.8" cy="15.5" r="1.2" fill="#ffc93c"/><circle cx="16.2" cy="15.5" r="1.2" fill="#ffc93c"/>`,
    tram: `<path d="M8.5 2.5h7M12 2.5V5M8 19l-2 2.5M16 19l2 2.5" fill="none" ${O}/><rect x="5.5" y="5" width="13" height="14" rx="4" fill="#ff7b86" ${O}/><path d="M8 8.5h8v4.5H8Z" fill="#fff" ${O}/><circle cx="12" cy="16" r="1.2" fill="#ffc93c"/>`,
    ferry: `<path d="M7 11V6.5h10V11" fill="#fff" ${O}/><path d="M3 11.5h18l-2.8 6.5H5.8Z" fill="#7fcf8f" ${O}/><path d="M2.5 21c1.6-1.4 3.2-1.4 4.8 0 1.6-1.4 3.1-1.4 4.7 0 1.6-1.4 3.1-1.4 4.7 0 1.6-1.4 3.2-1.4 4.8 0" fill="none" stroke="#0a5cff" stroke-width="1.8" stroke-linecap="round"/>`,
    trophy: `<path d="M7 5H3.5c0 3.6 1.4 5.5 4.2 6M17 5h3.5c0 3.6-1.4 5.5-4.2 6" fill="none" ${O}/><path d="M7 3h10v5.5a5 5 0 0 1-10 0Z" fill="#ffc93c" ${O}/><path d="M12 13.5V17M8 20.5c0-2 1.5-3.5 4-3.5s4 1.5 4 3.5Z" fill="#ffc93c" ${O}/>`,
    // Badges
    steps: `<ellipse cx="8.5" cy="9" rx="3" ry="4.6" fill="#ffd9a8" ${O}/><ellipse cx="15.5" cy="15" rx="3" ry="4.6" fill="#ffd9a8" ${O}/>`,
    compass: `<circle cx="12" cy="12" r="9" fill="#dfe6f5" ${O}/><path d="m12 5.5 2.6 6.5h-5.2Z" fill="#ff6b6b"/><path d="m12 18.5-2.6-6.5h5.2Z" fill="#0a5cff"/>`,
    ten: `<circle cx="12" cy="12" r="9" fill="#c8f0d8" ${O}/><text x="12" y="15.6" text-anchor="middle" font-family="Nunito,Arial,sans-serif" font-weight="900" font-size="10" fill="#1f7a4d">10</text>`,
    hundred: `<circle cx="12" cy="12" r="9" fill="#ffe7a8" ${O}/><text x="12" y="15.3" text-anchor="middle" font-family="Nunito,Arial,sans-serif" font-weight="900" font-size="8.4" fill="#a65f00">100</text>`,
    binoculars: `<circle cx="7" cy="15" r="4" fill="#a9c1ff" ${O}/><circle cx="17" cy="15" r="4" fill="#a9c1ff" ${O}/><path d="M5 11.5 7 5h3l1 6.5M19 11.5 17 5h-3l-1 6.5M11 13h2" fill="none" ${O}/>`,
    star: `<path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9Z" fill="#ffc93c" ${O}/>`,
    shield: `<path d="M12 2.5 20 5.5v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6Z" fill="#ff8fb8" ${O}/><path d="m8.4 12 2.5 2.5 4.7-5" fill="none" stroke="#2b2f45" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  };
  // Direction name -> [icon, rotation]
  const TURNS = { straight: ['turn', 0], 'slight-right': ['turn', 45], right: ['turn', 90], 'sharp-right': ['turn', 135], 'slight-left': ['turn', -45],
    left: ['turn', -90], 'sharp-left': ['turn', -135], uturn: ['uturn', 0], roundabout: ['roundabout', 0], arrive: ['arrive', 0], lift: ['turn', 0], stairs: ['stairs', 0] };
  const icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.hazard}</svg>`;
  const turn = dir => { const [n, deg] = TURNS[dir] || TURNS.straight; return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${deg}deg)">${P[n]}</svg>`; };
  return { icon, turn, has: name => name in P };
})();
const icon = ICON.icon;
