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

## Included workflow prototype features

- Citizen and authority login demonstrations
- GPS-assisted location capture
- Complaint IDs and status timelines
- Category, severity and AI-assisted priority scoring
- Duplicate grouping and citizen confirmations
- Nearby issue view and civic assistant chat
- Department and workforce views
- Heatmap and administrative report views
- Resolution before/after photo capture
- Citizen feedback, reopen and notification interactions
- English and Kannada interface toggle
