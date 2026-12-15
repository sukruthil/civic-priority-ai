# Civic Priority AI

A standalone, static prototype for citizen issue reporting and authority triage.

## Files

- `index.html` — portal chooser, login forms, and issue workflows
- `styles.css` — responsive layout and visual styles
- `app.js` — client-side demo interactions

## Run locally

Open `index.html` in a browser or run `python3 -m http.server 4173` from this directory.

## Prototype limitations

Authentication is a visual demo only and does not verify users or protect authority actions. Reports and uploaded photos are held in browser memory and disappear when the page is refreshed. Do not enter real passwords or sensitive personal information. A production deployment needs server-side authentication, role authorization, persistent storage, and server-side upload validation.
