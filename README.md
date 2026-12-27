# Heads Up!

Like Waze, but for people walking, riding bikes or using wheelchairs. People report problems on the footpath and the app warns everyone heading that way.

Walking, bike and wheelchair GPS with community alerts.

## What works now

- **Opening**: an animated loading screen (the footpath draws in under the walker and loops while the map loads), then the map flies down from the sky to your live location arrow.
- **Real GPS navigation**: type where you want to go (the search box cycles "Where to?" in 14 languages; tap it to see recent places), get a walking, bike or **wheelchair** route with turn-by-turn directions, spoken instructions, arrival time, re-routing and arrival detection. Routes avoid reported lifts out of order and blocked footpaths.
- **GPS arrow** like a car sat-nav, in **3D tilted**, **flat 2D** or **street level** view (the button on the map, or Profile). Street level is the point-of-view one: the camera sits just behind you and looks up the street.
- **Compass**: starts by itself when the app opens. iPhones only allow it after a tap, so there the loading screen has a Start button. A compass button shows while the map is turned; tap it to lock the map to north, tap again to unlock.
- **Looking around**: touching the map pauses following and dragging lets go of it; the locate button brings you back.
- **Map colours**: our own clean style with bold streets and grey footpaths that fade in as you zoom, in dark (default) or light.
- **Five report types**, each with a matching cartoon icon:
  1. **Hazard**: optional note.
  2. **Lift out of order**
  3. **Footpath blocked**: a second step asks Hazard, Cars or Roadworks, saved as the sub-type and shown on the report.
  4. **Steep or uneven surface**: others only get **Not there**; never expires on its own.
  5. **Escalator out of order**
- **Reports go exactly where you're standing** (your GPS position). Location must be on to report.
- **Responses**: others can press **Still there** (from anywhere) or **Not there** (only within 50 m of the report). 3 different users pressing Not there removes it. Types 1, 2, 3 and 5 also expire if nobody presses Still there for 7 days. One response per user per report; you can't respond to your own.
- **Each report stores**: type, sub-type, note, location, time reported, reporter ID, and the Still there / Not there counts.
- **Warnings only on approach**: a report pops up once, when it's ahead of you and within 100 m. Its pin pulses softly while you're within 100 m.
- **Distance**: counted automatically while the app has your location, per travel mode. No trips to start or finish. Ignores poor GPS fixes, standing still, and speeds over about 32 km/h (cars, trains). A web app can only count while it's open on screen.
- **Search**: matches near you come first, with how far away they are. "Office works" also finds "Officeworks".
- **Public transport**:
  - **Transport tab**: stops and stations near you (or search for any), each with its next departures, and every stop of a service with its route on the map. Tapping a stop on the map opens its times too.
  - **Trips**: the route preview compares going by yourself with public transport. Pick a trip and Go guides you to the stop, says what to catch and when to get off, then guides you the rest of the way. A button moves on by hand for tunnels and poor GPS.
  - **Live times** (green dot) wherever the operator shares them: delays, platforms and cancellations, refreshed every 30 seconds. Otherwise the timetable.
  - Wheelchair trips ask for step-free ones, check the parts outside stations for stairs, and say when a service's access isn't confirmed. Lifts inside stations aren't checked.
- **Profile**: travel mode, map view, km travelled, reports posted and checked. **Achievements** have their own page, with progress for each badge.
- **Animations**: short CSS animations throughout; with the phone's "reduce motion" setting on they become simple fades.
- **Access alerts** (automatic, nothing to vote on): stairs, no footpath, unpaved, steep, narrow gate (red) and maybe no footpath (amber: none is recorded). Everyone gets them, navigating or not, on the route or beside it. As you come up to one, that stretch pulses softly on the map and a small note stays up until you're past it.
- **Mute button** on the directions card. The app only speaks while navigating.
- **Footpaths first**: routes use footpaths and paths, and the road only where there's no other way. Each route shows how much of it is on footpaths.
- **Who goes where**: walking routes can use stairs. Wheelchair and bike routes never do: every route is checked for stairs, sent around them, and not offered at all if there's no step-free way.
- **Admin mode** (Profile):
  - Delete reports, place them anywhere, make them permanent, block routes, hide them from the map.
  - **Custom reports**: your own title, description and picture (one of our icons or any emoji), who it's for, and how close someone must be. Hidden ones aren't on the map or in lists for users; they only pop up when someone is near.
  - **Every access alert on the map** (see below). Tap one to block that stretch for everyone, remove it if it's wrong, or write a custom report there.
  - **Message everyone** (heat warning, Merry Christmas): write it in Profile, tap Copy to send, then paste it into `messages.json` on GitHub. It reaches everyone within a few minutes. Warnings pop up every time the app is opened, the others once; then they shrink into a small button at the top right that opens them again. Only people who can edit this repository can send one.

**Admin mode is not secure yet.** There are no accounts, so anyone can switch it on, and blocks and custom reports only work on the phone that made them. Both need the shared backend (Roadmap 1).

Everything is saved **only on the device** for now (browser localStorage). The sample reports are made-up examples around Gregory Hills NSW.

## Services used (all free, no keys)

| What | Service | Notes |
|---|---|---|
| Map | OpenFreeMap (tiles.openfreemap.org) | OpenStreetMap data, 3D buildings |
| Search as you type | Photon (photon.komoot.io) | |
| Search on Enter | Nominatim (nominatim.openstreetmap.org) | Max 1 request per second; fine for testing, not for a big public launch |
| Directions | Valhalla (valhalla1.openstreetmap.de) | Has a wheelchair profile, prefers footpaths, can avoid points, and says where the stairs are |
| Access alerts | Overpass (overpass-api.de) | Adds slopes, gates and "no footpath" records; without it, spots come from the map alone |
| Timetables, live times and trips | Transitous (api.transitous.org) | Combines operators' published timetables (GTFS) and live updates (GTFS-Realtime) |
| Backup directions | OSRM (routing.openstreetmap.de) | Walking and bike only |

These public servers are run by volunteers and are meant for light use. Before a big public launch, move to a paid plan (e.g. Stadia Maps, MapTiler, or your own Valhalla server).

## Run it

It's plain HTML/CSS/JavaScript, no build step.

```bash
cd heads-up
python3 -m http.server 8000
# open http://localhost:8000
```

GPS only works over `https://` (or localhost). The easiest way to try it on your phone is GitHub Pages: push this folder to a GitHub repo, then Settings → Pages → Deploy from branch → `main`. On your phone, open the link and use "Add to Home Screen".

**When you change a file in `css/` or `js/`**, raise the `?v=` number on all of them in `index.html`. Phones keep old copies for about 10 minutes, and a new page with old files gets stuck on the loading screen.

## Files

| File | What's in it |
|---|---|
| `index.html` | Screen layout |
| `css/style.css` | Look and feel |
| `messages.json` | Messages showing to everyone (`[]` = none) |
| `js/data.js` | The five report types, removal, expiry and 50 m rules, sample reports |
| `js/icons.js` | The cartoon icon set used everywhere |
| `icons/` | App icons for the home screen |
| `js/geo.js` | Distance maths, address search, directions |
| `js/transit.js` | Timetables, live departures and public transport trips |
| `js/mapstyle.js` | The map's dark and light styles |
| `js/spots.js` | Finds stairs, missing footpaths and so on for the access alerts |
| `js/app.js` | Map, GPS arrow, navigation, alerts, reporting, profile |
| `vendor/maplibre/` | MapLibre map library (BSD licence) |

Map data © OpenStreetMap contributors.

## Roadmap

1. **Shared alerts + accounts.** Right now alerts don't leave your phone. Add a backend (Supabase or Firebase) so everyone sees the same alerts, and real sign-in for profiles.
2. **Better wheelchair routing.** Add kerb heights, slopes and surface data; let users set their limits.
3. **Official data.** Pull in lift outages from transport operators, council roadworks feeds, and magpie maps where available.
4. **Moderation.** Rate limits, reporting abuse, trust scores for reporters.
5. **Native app.** Wrap with Capacitor (or rebuild in React Native) for App Store / Play Store, background location and push notifications.
6. An accessible-facilities layer (toilets, ramps, lifts that *are* working).
