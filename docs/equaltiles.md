# Moving Waterloo to EqualTiles (2026-12-23)

Notes from moving one Web Mercator raster site to [EqualTiles](https://equaltiles.org) and
[`.equat`](https://github.com/hfu/equat). It is one small area and one machine. It is not an official EqualTiles document.

## Result

| | Before (2026-10) | Now |
|---|---|---|
| Tiles | Web Mercator, z10–21, 512 px | EqualTiles (HEALPix, authalic WGS84), Norder 8–18, 512 px |
| Finest pixel here | about 3.7 cm | about 4.9 cm (source: 5 cm) |
| Files | one PMTiles, 7.4 GB | one `.equat`, 4.28 GB, 94,751 tiles |
| Making it | about 2 h 09 min | about 30 min |
| Serving | Martin on stars (XYZ) | HTTP Range from Source Cooperative, no tile server |
| Browser | MapLibre GL JS 5.6.0 | MapLibre GL JS 6.23.1, globe projection |

The size and time differences are **not a fair comparison of the two tile systems**. The tool, the WebP quality,
the number of processes and the finest pixel size are all different. Web Mercator z21 also used smaller pixels than the source.

File SHA-256: `dbd8891ac9340622a7ea35b3b424bc2ef200afa2597872543ee508a11ca909ff`

## Checks

- `equat verify` (the writer in hfu/equat, not our code): OK, 94,751 tiles.
- Face coordinates: our function and `lib/healpix.ts` of EqualTiles gave the same x, y to about 1e-15 at three points.
- Pixel placement: 40 random finest tiles were compared with the source GeoTIFF, pixel by pixel, using the rule in SPEC section 5.
  Mean colour error (0–255): **4.07**. With rows or columns flipped, or swapped: 53–54. Shifted by 2 pixels: 13.
- Browser drawing: compared with the old Mercator tiles (test area, z17, z19, z21). The best pixel shift was (0, 0) at all three.
  One 512 px tile took about 9 ms to draw after the data was loaded, on an 8-core Mac.

## What we learned

1. **The spec has raster tiles; the public MapLibre plugin does not read them yet.**
   `maplibre-gl-equaltiles` reads vector and elevation bundles. So `docs/equat.js` draws the imagery itself
   with `maplibregl.addProtocol`.
2. **In an equatorial face, the maths is very short.** With longitude `a` and `b = 3/4 · z` (z = sin of authalic latitude),
   face coordinates are `x = 0.5 + b + a`, `y = 0.5 + b − a`. In a Mercator tile, `a` depends only on the column and `b` only on the row.
   No approximation is needed, and the test "does this EqualTiles tile touch this Mercator tile" is exact.
3. **GDAL can cut HEALPix tiles directly.** PROJ has `+proj=healpix`, and a face is that plane turned by 45°.
   A rotated geotransform and `gdal.Warp` make the tiles, with the source mask as alpha.
4. **Parents are exact 2×2 means**, because the four children have the same area.
5. **`lat` matters.** EqualTiles uses authalic latitude. A reader that takes geodetic latitude draws about 14 km wrong
   at middle latitudes. Our reader refuses a file without `"lat": "authalic"`.
6. **One file is easy to host.** No tile server. The reader must check for status 206: if a server or cache answers
   200 to a Range request, the browser would download gigabytes.
7. **MapLibre GL JS 6 is ESM only.** Load `maplibre-gl.mjs` with `<script type="module">`. From a CDN, the worker loads without extra settings.
8. **Testing trap:** a browser pane that is in the background may draw no frames. Then no tiles are requested, and the map looks broken.
9. **Range requests need care in the browser.** With one request per tile, a view at zoom 19 took about 12 s to finish:
   30 requests with a median of 4.3 s, although one request alone took about 0.8 s (from Japan). Three changes made it
   9 requests, a median of 0.9 s and about 3.4 s in all: `cache: "no-store"` (we think the browser's HTTP cache made
   requests to the same URL wait for each other; we did not prove it), reading the whole index (220 KB) once,
   and merging reads of neighbouring tiles. These were single runs, and the three changes were not measured one by one.

## Limits

- The reader supports one equatorial face (4–7) and not the polar caps. That is enough for Waterloo (face 4).
- Tiles above Norder 8 are not made. Below map zoom 10 the image is not drawn.
- The browser does the resampling. A plain Web Mercator tile client cannot read the file.
- Buildings and roads are still Web Mercator vector tiles. We did not move them to EqualTiles.
- Not tested: Safari, Firefox, a real phone.

## How to make the file

```bash
python3 tools/equat_bake.py waterloo.tif waterloo.equat work/ --meta tools/meta.json
```

Needs GDAL Python bindings and numpy (we used GDAL 3.13 from Homebrew).
