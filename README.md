# Kerbside

Like Waze, but for people walking, riding bikes or using wheelchairs. People report problems on the footpath and the app warns everyone heading that way.

*Kerbside is a working name. Rename it whenever you like.*

## What works now (prototype)

- **Map of alerts**: lift/elevator out, ramp or kerb cut blocked, footpath closed, accessible toilet closed, construction, uneven surface, **magpie swooping zones** (drawn as a 150 m circle), flooding, bike lane blocked, other.
- **Travel mode**: Walk / Bike / Wheelchair. Alerts that don't affect your mode fade out. In Wheelchair mode, barriers (lift out, ramp blocked, path closed, toilet closed) show in red and sort to the top of the list.
- **Report**: tap Report, move the map so the crosshair is on the spot, pick a type, add a note.
- **Waze-style checking**: anyone can tap "Still there" (keeps it alive longer) or "Gone". When more people say gone than still there, it disappears. Every alert also expires on its own (lifts after 3 days, construction after 14, magpie zones after 6 weeks).
- **Trips**: Start trip uses GPS to measure distance. As you approach an alert for your mode (within 120 m) you get a banner, a vibration, and optionally a spoken warning.
- **Profile**: name, total km, km per mode, trips, alerts posted, alerts checked, badges, recent trips.
- **Simulate a trip** (Profile tab) for testing on a computer with no GPS.

Everything is saved **only on the device** for now (browser localStorage). The sample alerts are made-up examples around Gregory Hills NSW. If your phone shares its location, the map jumps to where you are, so it works anywhere in Sydney (or beyond).

## Run it

It's plain HTML/CSS/JavaScript, no build step.

```bash
cd kerbside
python3 -m http.server 8000
# open http://localhost:8000
```

GPS only works over `https://` (or localhost). The easiest way to try it on your phone is GitHub Pages: push this folder to a GitHub repo, then Settings → Pages → Deploy from branch → `main`. On your phone, open the link and use "Add to Home Screen".

## Files

| File | What's in it |
|---|---|
| `index.html` | Screen layout |
| `css/style.css` | Look and feel |
| `js/data.js` | Alert types, icons, how long each lasts, sample alerts |
| `js/app.js` | Map, reporting, voting, trip tracking, profile |
| `vendor/leaflet/` | Leaflet map library (BSD licence) |

Map tiles: © OpenStreetMap contributors, © CARTO. Check CARTO's terms before a public launch, or switch to a paid tile provider (MapTiler, Stadia, Mapbox).

## Roadmap

1. **Shared alerts + accounts.** Right now alerts don't leave your phone. Add a backend (Supabase or Firebase) so everyone sees the same alerts, and real sign-in for profiles.
2. **Accessible routing.** Plan routes that avoid reported barriers (OpenRouteService has a wheelchair profile).
3. **Official data.** Pull in lift outages from transport operators, council roadworks feeds, and magpie maps where available.
4. **Moderation.** Rate limits, reporting abuse, trust scores for reporters.
5. **Native app.** Wrap with Capacitor (or rebuild in React Native) for App Store / Play Store, background location and push notifications.
6. **Photos** on reports, and an accessible-facilities layer (toilets, ramps, lifts that *are* working).
