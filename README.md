# OpenSpy

**Free Open-Source Alternative to GeoSpy** — an **Anti-Gatekeeping Travel, Landmark & Public Spot Finder** powered by **on-device EXIF + OCR**, **OpenStreetMap**, **MapLibre GL JS v5 (3D Satellite Globe)**, and optional **Publik AI**.

Drop any screenshot, travel photo, clipboard paste (`⌘V`/`Ctrl+V`), or `.mp4`/`.mov` clip frame to pinpoint where it was filmed. EXIF GPS and on-device sign reading need no account and no API key; AI visual recon is an optional escalation.

## Architecture Highlights

- **Deterministic-First Pipeline (`src/lib/ocr.ts`, `src/lib/deterministic-engine.ts`, `/api/ground`):**
  - On-device Tesseract OCR reads storefront and street signage in the browser; the image never leaves the device for this step.
  - Recognized lines are ranked (generic words like `PHARMACY` or `OPEN` are dropped) and grounded against Photon / OpenStreetMap Nominatim.
  - Coordinates come from OSM, never from a language model. A single-word sign or a country/state centroid can never produce a street-level pin.
- **Publik AI Compliance (`src/lib/publik.ts`, `src/instrumentation.ts`):**
  - `Sign in with publik` is an on-demand, dismissible modal (`ensureSignedIn`) used only when AI recon is requested; `app_opened` / `active_session` telemetry still posts via `POST /api/v1/telemetry`.
  - Serverless-safe per-visitor `publik_cred` HttpOnly cookie storage (never caches visitor keys in module scope or `/tmp`).
  - Settings custom API key (`openspy_own_cred`) overrides `PUBLIK_API_KEY`; `PUBLIK_API_KEY` acts strictly as fallback.
  - Surfaces HTTP `402` using only `error.message` and `error.top_up_url`, and displays wallet usage strictly as percentages (`used_percent` / `prepaid_remaining_percent`).
- **Client-Side Anti-Doxxing & Privacy Pipeline (`src/lib/privacy-pipeline.ts`):**
  - Instant browser-side EXIF GPS check (`exifr`) — flies the 3D globe immediately at zero API cost when GPS metadata is present.
  - Browser-side face detection (`@mediapipe/tasks-vision`) blurs detected faces locally on `<canvas>` before any image leaves the device.
  - Compresses images to `<= 1568px` longest edge (`JPEG 0.84`, `< 350 KB`) to stay safely under Publik's 4 MB body limit.
  - System prompt strictly refuses private residential interiors and personal documents.
- **Optional 3-Pass AI Escalation (`src/lib/geo-engine.ts`, `/api/locate`):**
  - **Quick Recon** (`publik-balanced` + 1 search) & **Deep Recon** (`publik-smart` + up to 2 searches, automatic fallback to `publik-balanced`).
  - OCR sign lines are passed into the vision prompt and prioritized for OSM grounding; live grounding uses `POST /api/v1/search` and OpenStreetMap Nominatim / Overpass.
  - A `verified_pin` is downgraded whenever the referenced OSM place is only a country/state centroid or no POI was verified.
  - Honest 3-tier confidence output: `verified_pin` (`<100m`), `neighborhood_radius` (`2–15 km` radar circle), or `regional_candidates` (Top 3 pins + probability % + Clue Deduction Card).
- **Zero-Cost 3D Globe & Export (`src/components/GlobeMap.tsx`, `SpotCardExporter.tsx`):**
  - MapLibre GL JS v5 `globe` projection with ArcGIS World Imagery + OpenFreeMap vector labels & 3D buildings.
  - 1-click Google Street View, Apple Maps, Google Maps, IndexedDB local history, and 9:16 Spot Card PNG export (`html2canvas-pro`).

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
