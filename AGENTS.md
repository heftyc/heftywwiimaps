# AGENTS.md

Guidance for coding agents working in **Hefty WWII Maps** (`heftywwiimaps`).

## Overview

Interactive World War II history maps web app built with React 18, Vite, React Router, and Mapbox GL JS, deployed as a static SPA to Firebase Hosting (`dist/`).

## Commands

- `npm run dev` — Start Vite dev server
- `npm run build` — Production build to `dist/`
- `npm run preview` — Preview production build locally
- `npm run lint` — Run ESLint (`eslint . --report-unused-disable-directives --max-warnings 0`)

Always run `npm run lint` and `npm run build` after code changes to verify there are no warnings or build errors.

## Project Structure

- `src/App.jsx` — Client-side routes:
  - `/` → `HomePage`
  - `/maps/kamikaze-hits` (and `/kamikazehits` redirect) → `KamikazeMap`
  - `/maps/ship-timeline` → `ShipTimelineMap`
  - `*` → `Page404`
- `src/pages/` — Top-level route pages (`HomePage.jsx`, `KamikazeMap.jsx`, `ShipTimelineMap.jsx`, `Page404.jsx`)
- `src/components/` — Feature and shared UI components with co-located `.css` files:
  - `kamikaze-map/` — Kamikaze hits map (`Map.jsx`), popups, tutorial, about panel
  - `ship-timeline-map/` — Ship timeline map (`ShipTimelineMapCanvas.jsx`, `ShipTimelinePopup.jsx`)
  - `timeline/` — Shared `Timeline.jsx` playback/date-range control
  - `home-page/` — `HeadBanner.jsx`, `PageFooter.jsx`
  - `NavBar.jsx` — Top navigation bar
- `src/assets/` — Static images, flags, and SVG playback icons
- `public/data/` — Static map data (`deployments.json`, `Enterprise 1942 v7.geojson`)
- `scripts/` — Node `.mjs` data-processing scripts
- `firebase.json` — Firebase Hosting config (serves `dist/` with SPA rewrite to `/index.html`)

## Environment Variables

Configured via `.env` (do not commit secrets):

- `VITE_MAPBOX_GL_ACCESS_TOKEN` — Mapbox GL access token
- `VITE_MAPBOX_STYLE_ID` — Mapbox style for the kamikaze hits map
- `VITE_MAPBOX_SHIP_TIMELINE_STYLE_ID` — Mapbox style for the ship timeline map
- `VITE_SHIP_TIMELINE_GEOJSON_URL` / `VITE_SHIP_TIMELINE_DEPLOYMENTS_URL` — Optional overrides for `public/data/` paths

## Conventions

- **Linting:** ESLint 9 flat config (`eslint.config.js`) enforces `react`, `react-hooks`, and `react-refresh` rules with `--max-warnings 0`. Browser globals apply to `src/**`; Node globals apply to `scripts/**/*.mjs`.
- **Styling:** Plain CSS files co-located next to each component/page.
- **No test runner** is currently configured in `package.json`; rely on `npm run lint` and `npm run build` for verification.
