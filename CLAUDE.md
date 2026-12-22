# dwg7/waterloo — working rules

A small repository. Work through to the end without stopping. Stop and ask the user only where marked **STOP**.

## What this is

A GitHub Pages site (`docs/`) that shows the high-resolution (about 5 cm) drone image of Waterloo, Sierra Leone, from the new OpenAerialMap (OAM), with Overture Maps vectors on top, using MapLibre GL JS. This is a dwg7 activity. It is not an official OAM, HOT or EqualTiles project.

Goals:

1. **Try things for real and record the facts.** First the OAM PMTiles feature (`docs/oam-pmtiles.md`, 2026-10). Since 2026-12: keep the site up to date with [EqualTiles](https://equaltiles.org), and write down the know-how of doing so.
2. **Thank the people who made the image**, with accurate credit (`docs/credits.html`, `README.md`).

Background: UNopenGIS/7 issues #1023 (closed 2026-11-26) and #1019.

## The image (re-verify at the start of each task)

- OAM ID `6aae46379ed4c3b5f2d117f9`; API: `https://api.openaerialmap.org/meta/6aae46379ed4c3b5f2d117f9`; STAC: `https://api.imagery.hotosm.org/stac/collections/openaerialmap/items/6aae46379ed4c3b5f2d117f9`
- Waterloo, Sierra Leone; acquired 2026-02-07 to 2026-06-03; registered in OAM 2026-09-19
- DJI Mini 5 Pro, about 5 cm; provider HOT; license CC BY-SA 4.0; source GeoTIFF about 4.7 GB
- New OAM: `https://imagery.hotosm.org/browse?lat=8.3302&lon=-13.0693&zoom=17.2&selected_id=6aae46379ed4c3b5f2d117f9`
- uMap: `https://umap.hotosm.org/en/map/waterloo-open-drone-imagery_6651`

## How it is built (2026-12)

- Data: one `.equat` file (EqualTiles raster tiles, authalic WGS84), made by `tools/equat_bake.py` from the source GeoTIFF, hosted on Source Cooperative under `smartmaps/foil4gr1/waterloo/`. Upload with the `source-coop` profile of the AWS CLI. Never run `source-coop login` yourself. Do not overwrite a published file; use a new date in the name.
- Page: `docs/index.html` and `docs/equat.js`. No build step. MapLibre GL JS from a CDN with a pinned version and SRI.
- Vectors: `overture_buildings` and `overture_transportation` on stars.optgeo.org. Never create or change tiles on stars for these.
- Attribution is always visible on the map. `docs/credits.html` keeps: provider, dates, aircraft, resolution, CC BY-SA 4.0 with a link to the legal text, the OAM page, and that we changed the format. Tiles we distribute are also CC BY-SA 4.0. Plain English: short sentences, no idioms.
- Test locally with a server that supports HTTP Range.

## Rules

- **Do not contact anyone outside.** No messages to OAM or HOT people, no GitHub issues or comments. The user checks and sends. Drafts go in `drafts/` (must be fine to be public).
- **No annotations that identify a person from the imagery.** No marks or text pointing to houses or people. Just show the map.
- **Mind the load on servers.** Do not download big files repeatedly. Download once, then use the local copy. Do not hammer the packager API.
- **Pin versions.** MapLibre GL JS is pinned in the CDN URL.
- Commit author email must be `18297+hfu@users.noreply.github.com`.
- Reply to the user in Japanese (polite). Repository content is English (Japanese notes allowed).

## Documents

- `README.md`: what this repo is (English, easy). First lines say this is a dwg7 activity and not official OAM or HOT. Link to the map page, credits, thanks, and #1023.
- `DECISIONS.md`: what was decided and why.

## Done means

GitHub Pages is set to publish from `docs/`, the page opens, and the user gets a report: key points of `docs/oam-pmtiles.md`, the public URL, and what could not be verified.
