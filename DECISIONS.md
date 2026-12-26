# Decisions

## 2026-10-15: Try the OAM packager API first
The new OAM offers a "tilepack" API (`packager.imagery.hotosm.org`). We tried it before making anything ourselves, because the goal is to test the new OAM feature. Results are in `docs/oam-pmtiles.md`.

## 2026-10-19: Make our own PMTiles for the map
The OAM file works, but its highest zoom is 20 (256 px tiles, about 15 cm/px) because of the tile-count limit. The source is about 5 cm. To show the detail, we make a second file from the same OAM source image:
- WebP, 512 px tiles, z10 to z21, same specification as `freetown-mapterhorn` on stars.
- Tool: GDAL `gdal raster tile` (single source image). The patched Mapterhorn pipeline used for freetown exists only on another machine's local clone, so we could not reuse it. We kept the specification, not the tool.
- We keep the OAM file as a comparison. The OAM image stays the source, and the thanks to OAM, HOT and the people behind the image do not change.

## Licence of the tiles we serve
CC BY-SA 4.0, the same as the source image. We state that the format was changed (GeoTIFF to PMTiles) and that tiles were resampled.

## Files stay outside the repository
Large files (GeoTIFF, tiles, PMTiles) are not committed. They live in `/Users/hfu/waterloo-data/` and on stars. The repository holds code, docs and records only.

## Not done on purpose
- No contact with OAM or HOT people. Drafts go to `drafts/` for the maintainer to send.
- No marks or notes that point to people or houses on the imagery.

## 2026-10-22: Map reads imagery through Martin (XYZ), not through the pmtiles library
The map first used the pmtiles library on `depot.optgeo.org`. Browsers failed at the CORS pre-check (OPTIONS with `Range` returns 405 on the Caddy server). We did not change the stars server settings. The map uses `https://stars.optgeo.org/waterloo-oam` (Martin, CORS works) and does not load the pmtiles library. If depot gets the right CORS headers later, the pmtiles library can be used again.

## Placement on stars
New file `waterloo-oam.pmtiles` in `/home/stars/data/` (rsync to a temporary name, SHA-256 checked, then renamed). Martin picked it up without a restart. No existing file was changed.

## 2026-10-24: depot CORS fixed by stars; the map still uses Martin
The stars maintainers added CORS handling for `depot.optgeo.org` on 2026-10-22 (OPTIONS returns 204 with `Access-Control-Allow-Headers: Range`, and `Content-Range` is exposed). We re-checked on 2026-10-24: OPTIONS 204; three Range GETs returned 206.
We keep Martin XYZ for the map. Reason: stars saw a Range request answered with 200 (the whole 7.4 GB file) three times in a few minutes, through Cloudflare but not from the origin. The cause is not known. We have not checked whether the pmtiles library stops reading in that case. If we switch to direct reads later, the page should refuse a 200 answer to a Range request.

## 2026-10-24: Vector colours — cyan buildings, yellow roads, dark casing
The first version used red outlines with a light red fill. Red was hard to see on the red-brown roofs that are common in this scene. We compared four options on the same view (red; cyan, white and yellow, each over a dark casing). Cyan with a dark casing was readable on red roofs, blue roofs, sand and vegetation. White was weak on pale sand and roofs. Yellow was weak on sand.
- Buildings: cyan `#00e5ff` line over a dark navy casing, no fill (a fill makes the image details muddy).
- Roads (subtype `road` only): yellow `#ffd400` over a dark casing, so roads and buildings differ.
- Line width grows with zoom.
- This is our own judgement from looking at one area, not a test with many people. The light-over-dark casing on imagery is common in editors and satellite basemaps; the exact colours are our choice.

## 2026-12-23: Move to EqualTiles in one .equat file (maintainer's decision)
Aim: follow the progress of EqualTiles, keep the know-how, and bring the site back to life. Notes: `docs/equaltiles.md`.
- Imagery: `.equat` on Source Cooperative, `smartmaps/foil4gr1/waterloo/`. (The request said `foilg4r1`; only `foil4gr1` exists, so we read it as a typo.)
- Baked from the source GeoTIFF, not from the old Mercator tiles, to avoid resampling twice.
- `lat: authalic`, as the EqualTiles SPEC says. Norder 18 (about 4.9 cm) matches the 5 cm source.
- Our own small reader and drawer (`docs/equat.js`), because the public plugin does not read raster bundles. No code was copied from the plugin or from EqualTiles.
- MapLibre GL JS 6.23.1, globe projection, SRI for the CSS and the main module.
- Buildings and roads stay on stars as before.
- The old PMTiles file on stars and the old local data (source GeoTIFF, tiles, work files) were removed on 2026-12-23, after the new site was checked and the maintainer agreed. To bake again, download the source from OAM again (about 4.7 GB).
- The sections above about PMTiles and Martin describe the site until 2026-12-23.

## 2026-12-27: The agent reviews and merges our own pull requests (maintainer's decision)
Adopts D22 of dwg7/cafebabe. The rule and its limits are in `CLAUDE.md`, "Pull requests".
