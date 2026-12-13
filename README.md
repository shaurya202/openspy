# OpenSpy

OpenSpy is an open-source travel, landmark, and public spot locator built with on-device EXIF and OCR, OpenStreetMap, MapLibre GL JS v5 (3D Satellite Globe), and optional Publik AI.

Drop a screenshot, travel photo, clipboard paste (`⌘V`/`Ctrl+V`), or `.mp4`/`.mov` clip frame to find where it was filmed. EXIF GPS and on-device sign reading need no account and no API key; AI visual recon is an optional escalation.

## How it works

Before any image leaves your browser, `src/lib/privacy-pipeline.ts` checks EXIF GPS with `exifr` and flies the 3D globe immediately at zero API cost when GPS metadata is present. `@mediapipe/tasks-vision` detects and blurs faces locally on a `<canvas>`, then compresses images to `<= 1568px` on the longest edge (`JPEG 0.84`, `< 350 KB`) to stay under Publik's 4 MB body limit.

For images without GPS metadata, `src/lib/ocr.ts`, `src/lib/deterministic-engine.ts`, and `/api/ground` run Tesseract OCR in the browser so the image stays on the device. Recognized lines are ranked (generic words like `PHARMACY` or `OPEN` are dropped) and matched against Photon and OpenStreetMap Nominatim. Coordinates come from OSM, never from a language model, and a single-word sign or a country/state centroid can never produce a street-level pin.

When local clues are not enough, `src/lib/geo-engine.ts` and `/api/locate` offer two optional 3-pass AI modes: Quick Recon (`publik-balanced` plus 1 search) and Deep Recon (`publik-smart` plus up to 2 searches, with automatic fallback to `publik-balanced`). OCR sign lines go into the vision prompt and are prioritized for OSM grounding via `POST /api/v1/search` and OpenStreetMap Nominatim / Overpass. A `verified_pin` is downgraded whenever the referenced OSM place is only a country/state centroid or no POI was verified.

Results return in 3 tiers: `verified_pin` (`<100m`), `neighborhood_radius` (`2 to 15 km` radar circle), or `regional_candidates` (Top 3 pins with probability percentages and clue notes). The prompt refuses private residential interiors and personal documents.

`src/components/GlobeMap.tsx` renders a MapLibre GL JS v5 `globe` projection using ArcGIS World Imagery and OpenFreeMap vector labels and 3D buildings, paired with 1-click links to Google Street View, Apple Maps, and Google Maps, IndexedDB local history, and 9:16 Spot Ticket PNG export (`SpotCardExporter.tsx` via `html2canvas-pro`).

## Publik integration

In `src/lib/publik.ts` and `src/instrumentation.ts`, `Sign in with publik` (`ensureSignedIn`) opens on demand when AI recon or settings are requested, and `app_opened` / `active_session` telemetry posts via `POST /api/v1/telemetry`. Per-visitor `publik_cred` values live in HttpOnly cookies and are never cached in module scope or `/tmp`. A custom Settings key (`openspy_own_cred`) overrides `PUBLIK_API_KEY`, which acts strictly as a fallback. HTTP `402` responses surface only `error.message` and `error.top_up_url`, and wallet usage renders strictly as percentages (`used_percent` or `prepaid_remaining_percent`).

## Development

```bash
npm install
npm run dev
```

Verify the Publik startup instrumentation check:

```bash
npm run build
PUBLIK_SELF_TEST=1 npm run start
```
