# waterloo

**This is an activity of dwg7. It is not an official project of OpenAerialMap (OAM) or HOT.**

We show a high-resolution drone image of Waterloo, Sierra Leone on a web map, together with Overture Maps buildings.
The image comes from the new [OpenAerialMap](https://imagery.hotosm.org/). Since 2026-12 we draw it from
[EqualTiles](https://equaltiles.org) (equal-area tiles) in one [`.equat`](https://github.com/hfu/equat) file.

- Map: https://dwg7.unopengis.org/waterloo/
- Data: https://data.source.coop/smartmaps/foil4gr1/waterloo/waterloo-oam-2026-12.equat
- Credits and thanks: [docs/credits.html](https://dwg7.unopengis.org/waterloo/credits.html)
- Moving to EqualTiles, what we learned: [docs/equaltiles.md](docs/equaltiles.md)
- Our trial notes on the OAM PMTiles feature (2026-10): [docs/oam-pmtiles.md](docs/oam-pmtiles.md)
- Background: [UNopenGIS/7 #1023](https://github.com/UNopenGIS/7/issues/1023) (and #1019)

## Why

First (2026-10), people at OAM said the PMTiles feature is something you must try to understand.
So we tried it, and we wrote down what happened as facts. The notes are a report from someone who tried it.
They are not criticism.

Then (2026-12), EqualTiles moved forward. We update this small site to follow it, and keep the know-how.

## The image

| | |
|---|---|
| Title | Waterloo, Sierra Leone |
| Provider | HOT |
| Acquired | 2026-02-07 to 2026-06-03 |
| Aircraft | DJI Mini 5 Pro |
| Size of a pixel | about 5 cm |
| Added to OAM | 2026-09-19 |
| License | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| OAM page | [OAM](https://imagery.hotosm.org/browse?lat=8.3302&lon=-13.0693&zoom=17.2&selected_id=6aae46379ed4c3b5f2d117f9), ID `6aae46379ed4c3b5f2d117f9` |

We changed the format (GeoTIFF to EqualTiles). The tiles we serve are also CC BY-SA 4.0.
See [credits](docs/credits.html) for details.

## What is here

- `docs/index.html` – the map (MapLibre GL JS 6.23.1 from a CDN, no build step)
- `docs/equat.js` – reads the `.equat` file with HTTP Range and draws Web Mercator tiles in the browser
- `docs/credits.html` – credits, licenses, thanks
- `docs/equaltiles.md`, `docs/oam-pmtiles.md` – notes
- `tools/equat_bake.py` – cuts a GeoTIFF into EqualTiles raster tiles and packs a `.equat` file
- `CLAUDE.md`, `DECISIONS.md` – working rules and decisions

Large files are not in this repository.

## Thank you

To the people who flew and processed this survey; to HOT, who shared it under an open license;
to the people who built the new OAM; to Kenji Yoshida for EqualTiles; to OpenStreetMap and Overture Maps contributors.
Details are on the [credits page](docs/credits.html).

## Overture Maps

Buildings and roads: © Overture Maps Foundation, © OpenStreetMap contributors (ODbL).
See the [Overture attribution page](https://docs.overturemaps.org/attribution).

---

日本語：dwg7 の実験です（OAM・HOT・EqualTiles の公式なものではありません）。シエラレオネ・ウォータールーの約 5 cm のドローン画像（HOT 提供、CC BY-SA 4.0）を、EqualTiles（正積タイル）の `.equat` 1 ファイルにして、Overture の建物と重ねて表示します。得られた知見は `docs/equaltiles.md`、OAM の PMTiles 機能を試した記録は `docs/oam-pmtiles.md` にあります。
