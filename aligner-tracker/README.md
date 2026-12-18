# Aligner wear tracker

An offline-first PWA for tracking invisible aligner treatment over months: how many
hours the trays were actually worn each day, which tray is in, and how things felt.

Nothing leaves the device. There is no account, no server and no network call.

## Running it

Any static file server works. From this folder:

```bash
python3 -m http.server 8080
```

Then open <http://localhost:8080> in Chrome or Safari.

A service worker needs a secure context, so it registers on `localhost` and on any
`https://` host, but not on a plain `http://` address on the local network.

## Installing it on a phone

The app is only genuinely useful installed, because the main interaction is a single
tap when the trays come out. Put the folder on any static host over HTTPS, then:

- **iPhone or iPad** — open the page in Safari, Share, then *Add to Home Screen*.
- **Android** — open it in Chrome and accept *Install app*, or use the menu.

After the first load it works with no network at all, including in aeroplane mode.

## How wear time is counted

Each removal is logged as a session: trays out at one time, back in at another. A day's
worn hours are the hours in that day minus the time the trays were out, so
`24 − 2.6 = 21.4 h`. Sessions that cross midnight are split across both days.

Two honest edges, deliberately:

- A day with nothing logged is marked **not logged**, not a perfect 24 hours, and is
  left out of averages. Blank days should look blank.
- Today counts only the hours that have actually happened, and is never marked as
  having missed the goal while it is still running.

Typed hours override the sessions for that day, and the export marks which days were
typed rather than logged.

## The files

| File | What it does |
| --- | --- |
| `index.html` | Markup for all four screens and the dialogs |
| `styles.css` | Palette, type scale, layout, dark mode |
| `js/calc.js` | Wear-time maths, pure functions, no DOM |
| `js/store.js` | IndexedDB with a localStorage fallback |
| `js/app.js` | Patient screens, rendering, interaction, export |
| `viewer.html`, `viewer.css`, `js/viewer.js` | The clinician's read-only report |
| `sw.js` | Precaches the shell so it opens offline |
| `manifest.webmanifest` | Install metadata and icons |

`js/calc.js` has no browser dependencies and is covered by `tests/calc.test.js`:

```bash
node tests/calc.test.js
```

## Clinician view

`viewer.html` is a separate, read-only page for the orthodontist. They open the patient's
exported file and get the whole treatment on one screen: averages, a per-tray table, every
day as a bar, a month-by-month calendar, the five lowest days, and the patient's notes.
Several patients can be open at once, and the report prints cleanly to PDF.

The file is read in the browser. Nothing is uploaded, and nothing is stored unless the
clinician ticks **Keep on this device** for a patient, which can be undone with *Remove*.
A JSON backup carries the full record; a CSV carries daily hours only, and the report says
so rather than quietly presenting typed hours as measured ones.

## Data in and out

- **Export CSV** — one row per day: hours worn, whether the goal was met, where the
  number came from, removals, minutes out, tray number, notes. This is the file to take
  to an appointment.
- **Backup JSON** — a full copy, which *Restore a backup* reads back on any device.

## Known limits

- Data lives in this browser profile on this device. Clearing site data erases it, so
  take a JSON backup now and then.
- There is no reminder or notification; the app does not nag.
- One patient per installation, by design.
