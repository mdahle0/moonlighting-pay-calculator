# VISN 9 Moonlighting

A small static web app for tracking per-diem/moonlighting shifts and calculating pay by pay period.

## Features

- **Log a day** — describe your day in plain text (or voice), and Claude parses it into exam counts per site. Review before saving.
- **Manual entry** — fill in exam counts per site for any day in the current pay period.
- **Calendar** — view logged days and running pay-period totals.
- **Settings** — configure sites, rate groups, exam-type labels, and pay period schedule (weekly or biweekly).

## Running it

This is a static site with no build step or dependencies. Serve the folder with any static file server, for example:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in your browser.

## Installing as an iPhone app

This is a PWA (installable web app) with an icon, standalone display mode, and offline caching via a service worker. To install it on your iPhone:

1. Host the site somewhere reachable from your phone over **HTTPS** (e.g. GitHub Pages, Netlify, Vercel — service workers require a secure context, and iOS treats plain `http://` as insecure except on `localhost`).
2. Open the site in Safari on your iPhone.
3. Tap the Share icon, then **Add to Home Screen**.

Once installed, it launches full-screen from the home screen icon and keeps working offline.
