# Heads Up!

Like Waze, but for people walking, riding bikes or using wheelchairs. People report problems on the footpath and the app warns everyone heading that way.

Walking, bike and wheelchair GPS with community alerts.

## What works now

- **Opening**: an animated loading screen (the footpath draws in under the walker and loops while the map loads), then the map flies down from the sky to your live location arrow.
- **Real GPS navigation**: type where you want to go (the search box cycles "Where to?" in 14 languages; tap it to see recent places), get a walking, bike or **wheelchair** route with turn-by-turn directions, spoken instructions, arrival time, re-routing and arrival detection. Routes avoid reported lifts out of order and blocked footpaths.
- **GPS arrow** like a car sat-nav, in **3D tilted** or **flat 2D** view (Profile). The locate button uses the classic navigation arrow.
- **Five report types**, each with a matching cartoon icon (no emoji, so they look the same on every phone):
  1. **Hazard**: optional note and optional photo.
  2. **Lift out of order**
  3. **Footpath blocked**: a second step asks Hazard, Cars or Roadworks, saved as the sub-type and shown on the report.
  4. **Steep or uneven surface**: others only get **Not there**; never expires on its own.
  5. **Escalator out of order**
- **Reports go exactly where you're standing** (your GPS position). Location must be on to report.
- **Responses**: others can press **Still there** (from anywhere) or **Not there** (only within 50 m of the report). 3 different users pressing Not there removes it. Types 1, 2, 3 and 5 also expire if nobody presses Still there for 7 days. One response per user per report; you can't respond to your own.
- **Each report stores**: type, sub-type, note, photo (hazard only), location, time reported, reporter ID, and the Still there / Not there counts.
- **Warnings only on approach**: a report pops up once, when it's ahead of you and within your warning distance (default 200 m; 100 to 400 m in Profile). Its pin pulses softly while you're within 100 m.
- **Distance**: counted automatically while the app has your location, per travel mode. No trips to start or finish. Ignores poor GPS fixes, standing still, and speeds over about 32 km/h (cars, trains). A web app can only count while it's open on screen.
- **Profile**: travel mode, map view, warning distance, voice on/off, km travelled, routes finished, reports posted and checked, badges.
- **Animations**: short CSS animations throughout; with the phone's "reduce motion" setting on they become simple fades.
- **Simulate**: Profile, "Simulate a walk", or search a place and tap Simulate (for testing without GPS).

Everything is saved **only on the device** for now (browser localStorage). The sample reports are made-up examples around Gregory Hills NSW.

## Services used (all free, no keys)

| What | Service | Notes |
|---|---|---|
| Map | OpenFreeMap (tiles.openfreemap.org) | OpenStreetMap data, 3D buildings |
| Search as you type | Photon (photon.komoot.io) | |
| Search on Enter | Nominatim (nominatim.openstreetmap.org) | Max 1 request per second; fine for testing, not for a big public launch |
| Directions | Valhalla (valhalla1.openstreetmap.de) | Has a wheelchair profile and can avoid points |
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

## Files

| File | What's in it |
|---|---|
| `index.html` | Screen layout |
| `css/style.css` | Look and feel |
| `js/data.js` | The five report types, removal, expiry and 50 m rules, sample reports |
| `js/icons.js` | The cartoon icon set used everywhere |
| `icons/` | App icons for the home screen |
| `js/geo.js` | Distance maths, address search, directions |
| `js/app.js` | Map, GPS arrow, navigation, alerts, reporting, profile |
| `vendor/maplibre/` | MapLibre map library (BSD licence) |

Map data © OpenStreetMap contributors.

## Roadmap

1. **Shared alerts + accounts.** Right now alerts don't leave your phone. Add a backend (Supabase or Firebase) so everyone sees the same alerts, and real sign-in for profiles.
2. **Better wheelchair routing.** Add kerb heights, slopes and surface data; let users set their limits.
3. **Official data.** Pull in lift outages from transport operators, council roadworks feeds, and magpie maps where available.
4. **Moderation.** Rate limits, reporting abuse, trust scores for reporters.
5. **Native app.** Wrap with Capacitor (or rebuild in React Native) for App Store / Play Store, background location and push notifications.
6. **Photos** on reports, and an accessible-facilities layer (toilets, ramps, lifts that *are* working).
