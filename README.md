# Trip Planner

Europe trip planner — Aug 29 to Oct 8, 2026.

---

## How to update the trip

Edit the config, commit, and push. The live site updates automatically. That's it.

The config is split for easy editing:

- **`config-files/NN_<slug>.json`** — one file per stop (e.g. `config-files/10_vienna.json`). Edit a city here.
- **`config-files/trip-manifest.json`** — lists the stop files **in itinerary order**. The `NN_` number prefix
  mirrors this order.
- **`config-files/main-config.json`** — everything trip-wide (page title, stats, timelines, acts, train/stays
  regions, notes).

`loadTripConfig()` in `app.js` fetches all of these and merges them at runtime — there is no build
step.

---

## Where the live site lives

**https://sabbatical-planner.mccann79.workers.dev**

Hosted on Cloudflare Workers as static assets. Cloudflare watches this repo, so **every push to `main`
redeploys** — no build, no dashboard step. A local commit you haven't pushed deploys nothing.

`wrangler.jsonc` is the whole hosting config. Its `"directory": "./"` means **the entire repo root is
served**, minus whatever `.assetsignore` excludes. Anything you commit outside that exclusion list is
published, so add new non-site files to `.assetsignore` rather than assuming they stay private.

`.assetsignore` is also what keeps deploys working: Cloudflare rejects any single asset over 25 MiB, and
`.git/` pack files pass that as the repo grows. Excluding `.git/` is not optional.

Config edits show up on a normal reload (the JSON fetches are cache-busted). Changes to `index.html`,
`app.js`, or `styles.css` may need a hard refresh (Cmd+Shift+R) before you see them.

### It's private

The site sits behind **Cloudflare Access** with an email allowlist. Visitors get a login page, enter their
address, and receive a one-time PIN — no password, no account. Anyone not on the list is turned away
before reaching the site.

**To let someone in:** Cloudflare Zero Trust → Access → Applications → `sabbatical-planner` → the Allow
policy → Include → Selector **Emails** → add their address → Save. The address must be a real inbox they
can check, since that's where the PIN goes — a typo fails silently at login, not at save.

Everyone you add can reach every file in the repo, not just the trip pages. Keep that in mind before
committing anything private here.

---

## Config — what you can change

### Stops (cities, dates, order)

Each stop is one file in `config-files/`:

```json
// config-files/1_amsterdam.json
{
  "name": "Amsterdam",
  "country": "nl",
  "start": "2026-08-29",
  "nights": 2,
  "lat": 52.3676, "lng": 4.9041,
  "arrival": "✈ ORD→AMS",
  "transport": null,
  "hub": true
}
```

- **Add a city** — create `config-files/NN_<slug>.json` and add its basename to `config-files/trip-manifest.json` at the
  right position (renumber neighbors if needed so the `NN_` prefixes stay in order)
- **Remove a city** — delete its file and its `config-files/trip-manifest.json` entry
- **Change dates** — update `"start"` (YYYY-MM-DD) and `"nights"` in that stop's file only. Every other date reference auto-updates.
- **`"hub": true`** — makes the stop appear brighter in the route bar (use for major cities)
- **Flights** — detected automatically when `"arrival"` starts with ✈
- **`"country"`** — must be one of: `nl` `be` `de` `at` `cz` `uk` `fr` `it`

### Placeholders — never type a date twice

Any text field in the JSON supports these:

| Placeholder | Becomes |
|---|---|
| `{date:Florence}` | Florence's arrival date, e.g. "Sep 27" |
| `{tripStart}` | First stop's start, e.g. "Aug 29" |
| `{tripEnd}` | Last stop's checkout, e.g. "Oct 7" |
| `{totalNights}` | Sum of nights across all stops |
| `{totalStops}` | Number of cities |

So `"footerLeft": "Chicago → Europe · {tripStart} to {tripEnd}, 2026 · {totalStops} cities"` always shows the right dates, even after you reshape the trip.

### Auto-computed values — never type these at all

- **Act subtitle date range and nights** — computed from the stops in that act
- **Train/Stays region date range and nights** — same
- **Leg route** ("Amsterdam → Bruges") — auto-built from prev stop → this stop
- **Leg detail date** — prepended automatically; just write the duration/operator like `"~3h · ICE"`

You only set `tagline` on acts/regions, and the renderer combines: `{dateRange} · {tagline} · {nights}`.

### "You are here" on the map

A little rust figure standing on a pulsing ring marks where the trip is today. While the trip is
running he stands beside whichever city pin owns that date (same rule the calendar uses) and that
city's popup gains a "You are here · Day N" line. Before the trip starts and after it ends he stands
at home instead, carrying a label like "Home · 2 days to go", and the map opens fitted wide enough
to show home and the route together. Both come from `main-config.json`:

```json
"home": { "name": "Chicago", "lat": 41.8781, "lng": -87.6298, "tz": "America/Chicago" },
"tripTimeZone": "Europe/Paris"
```

**Time zones matter here.** The marker answers "where is the trip right now", which depends on the
traveller's clock, not the viewer's — a phone in Chicago and one in Rome disagree about the date
for seven hours of every evening, and on a travel day that's two different cities. So the marker
resolves against `tripTimeZone` during the trip, and against `home.tz` for the pre-departure
countdown. Every viewer sees the same thing wherever they are. (All stops but London are CET/CEST;
London trails by an hour, which only shows in the last hour of a London day.)

Add `?today=2026-09-08` to the URL to preview the marker on any date without waiting for the
calendar to catch up.

### Labels and stats

```json
"pageTitle":           "Europe — Aug 29 to Oct 8, 2026",
"footerLeft":          "Chicago → Europe · 8 countries",
"footerUpdated":       "Updated May 2026",
"statReservationFees": "~$110–160",
"statTotalNights":     "41",
"statTotalCost":       "~$6,000",
"timelineNow":         "Reserve <strong>Eurostar</strong>..."
```

Keys starting with `_` are comments — the app ignores them.

### Adding a new field to the HTML

1. Add a key to `config-files/main-config.json`, e.g. `"myNote": "some text"`
2. Put `data-config="myNote"` on any element in the HTML
3. Use `data-config-html="myNote"` if the value contains HTML like `<strong>`

---

## Editing descriptions, hotel picks, and train details

These all live in the stop's own `config-files/NN_<slug>.json` file — each has its own `description`, `hotel.picks`, and `leg` block. Edit the JSON, commit, push, done.

---

## Photos (the slideshow on each city)

Each stop shows an auto-advancing slideshow (one photo every 4 seconds, with hover-pause, arrows, and dots) between the weather bar and the description. The photos live in the `photos/` folder and are listed per stop:

```json
"photos": ["salzburg_photo1.jpg", "salzburg_photo2.jpg", "salzburg_photo3.jpg"]
```

**Naming convention:** `{city}_photo{n}` — lowercase city name, no spaces (`salzburg_photo1`, `paris_photo7`). Any image format works (`.jpg`, `.png`, `.webp`, …); the extension in the filename is what matters.

**To add or swap a photo:**
1. Drop the image file into the `photos/` folder.
2. Add (or change) its filename in that stop's `photos` array.
3. Commit and push.

The slideshow plays them in array order. Remove an entry to drop a photo; an empty array hides the slideshow for that stop.

**Placeholders:** the repo currently ships labeled SVG placeholders (each names the city and a suggested subject) so the feature works out of the box. Replace them with real photos — overwrite the file and, if your real photo uses a different extension, update the filename in the array. `scripts/gen-photo-placeholders.js` regenerates placeholders and **skips any file that already exists**, so it never clobbers a real photo you've added.

---

## Handing the trip to Claude (one combined file)

To attach the whole trip to a Claude project as a single file, run:

```
npm --prefix scripts run build-config
```

(The npm tooling lives in `scripts/` to keep the root clean, so runs need the
`--prefix scripts` flag — or just `cd scripts && npm run build-config`.)

This merges `main-config.json` and every stop (in itinerary order) into
`combined-config.json` at the repo root — one read-only snapshot, optimized for an
LLM to read: stops inline top-to-bottom, editing conventions kept up top, and the
baked `rail-routes.json` map geometry excluded so it doesn't drown the content.

It's a snapshot — edit the source files in `config-files/` and re-run the script;
never hand-edit `combined-config.json` (it's gitignored so it can't drift from source).

---

## Files

| File | Purpose |
|------|---------|
| `index.html` | The app |
| `config-files/NN_<slug>.json` | One file per stop — edit a city here |
| `config-files/trip-manifest.json` | The stop files, in itinerary order |
| `config-files/main-config.json` | Trip-wide labels, stats, timelines, acts, regions, notes |
| `config-files/rail-routes.json` | Baked per-leg rail track geometry for the map |
| `scripts/build-combined-config.js` | Merges the config into one `combined-config.json` for Claude |
| `wrangler.jsonc` | Cloudflare hosting config — serves the repo root as static assets |
| `README.md` | This file |
