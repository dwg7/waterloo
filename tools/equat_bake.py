#!/usr/bin/env python3
"""Cut one GeoTIFF into EqualTiles raster tiles (HEALPix, authalic WGS84) and pack them into a .equat file.

Needs GDAL Python bindings and numpy. Layout: equat 0.1 (https://github.com/hfu/equat, documents/SPEC.md);
tile rules: EqualTiles SPEC sections 2-5.

  equat_bake.py SRC.tif OUT.equat WORKDIR [--jobs N] [--bbox W S E N]

Only one equatorial face (4..7) is supported, which is enough for a small area away from face edges.
"""
import argparse, datetime, gzip, json, math, multiprocessing as mp, os, shutil, struct, sys
import numpy as np
from osgeo import gdal, osr

gdal.UseExceptions()

A, F = 6378137.0, 1 / 298.257223563
E2 = F * (2 - F)
E = math.sqrt(E2)
WIDTH, MAXORDER, BLOCKORDER, MINORDER = 512, 18, 15, 8
LEVEL = MAXORDER + 9                      # pixel order: a face is 2**LEVEL pixels wide
BLOCK = WIDTH << (MAXORDER - BLOCKORDER)  # 4096 pixels
HPX = "+proj=healpix +lon_0=0 +ellps=WGS84 +units=m +no_defs"


def q(s):
    return (1 - E2) * (s / (1 - E2 * s * s) + math.atanh(E * s) / E)


QP = q(1.0)
R = A * math.sqrt(QP / 2)                 # authalic radius, the sphere PROJ's healpix uses


def face_xy(lon, lat, face):
    """Face coordinates (x to the north-east, y to the north-west) for the equatorial zone."""
    z = q(math.sin(math.radians(lat))) / QP
    if abs(z) > 2 / 3:
        raise ValueError("polar caps are not supported")
    a = (math.radians(lon) - (face - 4) * math.pi / 2) / (math.pi / 2)
    b = z * 3 / 4                         # (3*pi/8 * z) / (pi/2)
    return 0.5 + b + a, 0.5 + b - a


def interleave(ix, iy):
    n = 0
    for i in range(24):
        n |= ((ix >> i) & 1) << (2 * i) | ((iy >> i) & 1) << (2 * i + 1)
    return n


def tile_id(face, k, ix, iy):
    return 4 * 4**k - 4 + face * 4**k + interleave(ix, iy)


def encode(rgba):
    """RGBA array (4, 512, 512) to WebP bytes, or None when fully transparent."""
    if not rgba[3].any():
        return None
    bands = 3 if rgba[3].min() == 255 else 4
    mem = gdal.GetDriverByName("MEM").Create("", WIDTH, WIDTH, bands, gdal.GDT_Byte)
    for i in range(bands):
        mem.GetRasterBand(i + 1).WriteArray(rgba[i])
    name = f"/vsimem/{os.getpid()}.webp"
    gdal.GetDriverByName("WEBP").CreateCopy(name, mem, options=["QUALITY=80"])
    size = gdal.VSIStatL(name).size
    fh = gdal.VSIFOpenL(name, "rb")
    data = gdal.VSIFReadL(1, size, fh)
    gdal.VSIFCloseL(fh)
    gdal.Unlink(name)
    return bytes(data)


def halve(rgba):
    """2x2 mean, weighted by alpha. Exact for HEALPix: the four children have equal area."""
    h, w = rgba.shape[1] // 2, rgba.shape[2] // 2
    v = rgba.reshape(4, h, 2, w, 2).astype(np.uint32)
    alpha = v[3].sum(axis=(1, 3))
    out = np.zeros((4, h, w), np.uint8)
    div = np.maximum(alpha, 1)
    for i in range(3):
        out[i] = (v[i] * v[3]).sum(axis=(1, 3)) // div
    out[3] = alpha // 4
    return out


class Store:
    """Append-only tile store of one worker process."""

    def __init__(self, work, name):
        self.name = name
        self.data = open(os.path.join(work, name + ".dat"), "ab")
        self.index = open(os.path.join(work, name + ".idx"), "ab")

    def put(self, tid, blob):
        if blob is None:
            return
        self.index.write(struct.pack("<QQI", tid, self.data.tell(), len(blob)))
        self.data.write(blob)

    def flush(self):
        self.data.flush()
        self.index.flush()


CTX = {}


def init(src, work, face):
    gdal.SetCacheMax(256 * 1024 * 1024)
    CTX.update(src=gdal.Open(src), work=work, face=face, store=Store(work, f"w{os.getpid()}"))


def bake_block(block):
    bx, by = block
    face, store = CTX["face"], CTX["store"]
    c0, r0 = bx * BLOCK, by * BLOCK
    n, m = 2**LEVEL, R * math.pi / 4
    a = m / n
    # Pixel (col, row) -> healpix metres: the face square is the healpix plane turned by 45 degrees.
    gt = (m * (c0 - r0) / n, a, -a, m * ((c0 + r0) / n - 1), a, a)
    gt = (gt[0] + (face - 4) * R * math.pi / 2,) + gt[1:]
    dst = gdal.GetDriverByName("MEM").Create("", BLOCK, BLOCK, 4, gdal.GDT_Byte)
    srs = osr.SpatialReference()
    srs.ImportFromProj4(HPX)
    dst.SetProjection(srs.ExportToWkt())
    dst.SetGeoTransform(gt)
    dst.GetRasterBand(4).SetColorInterpretation(gdal.GCI_AlphaBand)
    gdal.Warp(dst, CTX["src"], resampleAlg="cubic", errorThreshold=0.125)
    img = dst.ReadAsArray()
    del dst
    if not img[3].any():
        return 0
    count = 0
    for k in range(MAXORDER, BLOCKORDER - 1, -1):
        side = 1 << (k - BLOCKORDER)
        for ty in range(side):
            for tx in range(side):
                blob = encode(img[:, ty * WIDTH:(ty + 1) * WIDTH, tx * WIDTH:(tx + 1) * WIDTH])
                store.put(tile_id(face, k, bx * side + tx, by * side + ty), blob)
                count += blob is not None
        if k > BLOCKORDER:
            img = halve(img)
    np.save(os.path.join(CTX["work"], f"l{BLOCKORDER}_{bx}_{by}.npy"), img)
    store.flush()
    return count


def varint(out, v):
    while v >= 0x80:
        out.append((v & 0x7F) | 0x80)
        v >>= 7
    out.append(v)


def directory(entries):
    """PMTiles v3 directory of (tile_id, offset, length, run_length), gzip."""
    out = bytearray()
    varint(out, len(entries))
    last = 0
    for e in entries:
        varint(out, e[0] - last)
        last = e[0]
    for e in entries:
        varint(out, e[3])
    for e in entries:
        varint(out, e[2])
    for i, e in enumerate(entries):
        prev = entries[i - 1] if i else None
        varint(out, 0 if prev and e[1] == prev[1] + prev[2] else e[1] + 1)
    return gzip.compress(bytes(out), 9, mtime=0)


def pack(work, out, face, bounds, meta):
    records = []
    for name in sorted(os.listdir(work)):
        if name.endswith(".idx"):
            with open(os.path.join(work, name), "rb") as fh:
                records += [(t, name[:-4], o, n) for t, o, n in struct.iter_unpack("<QQI", fh.read())]
    records.sort()
    assert len({r[0] for r in records}) == len(records), "duplicate tile"
    entries, pos = [], 0
    for t, _, _, n in records:
        entries.append((t, pos, n, 1))
        pos += n
    size = 4096
    while True:
        leaves, root = bytearray(), []
        for i in range(0, len(entries), size):
            leaf = directory(entries[i:i + size])
            root.append((entries[i][0], len(leaves), len(leaf), 0))
            leaves += leaf
        rootb = directory(root)
        if len(rootb) <= 16384 - 144:
            break
        size *= 2
    metab = gzip.compress(json.dumps(meta, ensure_ascii=False).encode(), 9, mtime=0)
    root_off = 144
    meta_off = root_off + len(rootb)
    leaf_off = meta_off + len(metab)
    data_off = leaf_off + len(leaves)
    w, s, e, n_ = bounds
    e7 = lambda v: round(v * 1e7)
    head = struct.pack(
        "<5s2xB11Q6B4iB2iH15x", b"equat", 1,
        root_off, len(rootb), meta_off, len(metab), leaf_off, len(leaves), data_off, pos,
        len(records), len(records), len(records),
        1, 2, 1, 4, meta["minOrder"], meta["maxOrder"],
        e7(w), e7(s), e7(e), e7(n_), 14, e7((w + e) / 2), e7((s + n_) / 2), 1 << face)
    assert len(head) == 144
    files = {}
    with open(out, "wb") as fh:
        for part in (head, rootb, metab, bytes(leaves)):
            fh.write(part)
        for _, name, off, n in records:
            src = files.get(name) or files.setdefault(name, open(os.path.join(work, name + ".dat"), "rb"))
            src.seek(off)
            fh.write(src.read(n))
    return len(records)


def lonlat_bounds(ds):
    src = ds.GetSpatialRef()
    dst = osr.SpatialReference()
    dst.ImportFromEPSG(4326)
    for srs in (src, dst):
        srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    ct = osr.CoordinateTransformation(src, dst)
    gt = ds.GetGeoTransform()
    pts = [ct.TransformPoint(gt[0] + gt[1] * c, gt[3] + gt[5] * r)[:2]
           for c in np.linspace(0, ds.RasterXSize, 33) for r in np.linspace(0, ds.RasterYSize, 33)]
    lon, lat = zip(*pts)
    return min(lon), min(lat), max(lon), max(lat)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("work")
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("--bbox", nargs=4, type=float, help="W S E N in degrees, to bake a part only")
    ap.add_argument("--meta", help="JSON file with extra metadata keys (source, attribution, license)")
    args = ap.parse_args()
    if os.path.exists(args.work):
        sys.exit(f"{args.work} exists; remove it first")
    os.makedirs(args.work)
    w, s, e, n = args.bbox or lonlat_bounds(gdal.Open(args.src))
    face = 4 + round((w + e) / 2 / 90) % 4
    pts = [face_xy(lon, lat, face) for lon in np.linspace(w, e, 65) for lat in np.linspace(s, n, 65)]
    xs, ys = zip(*pts)
    assert min(xs + ys) > 0 and max(xs + ys) < 1, "area reaches a face edge"
    nb = 1 << BLOCKORDER
    # The area is a slanted square in face coordinates; blocks outside the image come out empty and are skipped.
    blocks = [(bx, by) for by in range(int(min(ys) * nb), int(max(ys) * nb) + 1)
              for bx in range(int(min(xs) * nb), int(max(xs) * nb) + 1)]
    print(f"face {face}, {len(blocks)} blocks", flush=True)
    done = []
    with mp.Pool(args.jobs, init, (args.src, args.work, face)) as pool:
        for i, (block, count) in enumerate(zip(blocks, pool.imap(bake_block, blocks, 4))):
            if count:
                done.append(block)
            if i % 200 == 199:
                print(f"{i + 1}/{len(blocks)}", flush=True)
    # Coarser orders, one level at a time, from the arrays of the level below.
    store, level = Store(args.work, "overview"), set(done)
    for k in range(BLOCKORDER - 1, MINORDER - 1, -1):
        parents = sorted({(x >> 1, y >> 1) for x, y in level})
        for px, py in parents:
            img = np.zeros((4, 2 * WIDTH, 2 * WIDTH), np.uint8)
            for i in range(4):
                child = (2 * px + (i & 1), 2 * py + (i >> 1))
                if child in level:
                    img[:, (i >> 1) * WIDTH:((i >> 1) + 1) * WIDTH, (i & 1) * WIDTH:((i & 1) + 1) * WIDTH] = \
                        np.load(os.path.join(args.work, f"l{k + 1}_{child[0]}_{child[1]}.npy"))
            img = halve(img)
            store.put(tile_id(face, k, px, py), encode(img))
            np.save(os.path.join(args.work, f"l{k}_{px}_{py}.npy"), img)
        level = set(parents)
    store.flush()
    meta = {
        "equaltiles": {"spec": "0.1", "extent": 4096, "tileY": "up"},
        "made": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lat": "authalic", "ellipsoid": "WGS84",
        "kind": "raster", "format": "webp", "encoding": "rgba", "width": WIDTH,
        "layers": [], "minOrder": MINORDER, "maxOrder": MAXORDER,
        "coverage": {"bboxes": [[w, s, e, n]], "emptyCellsWritten": False},
    }
    if args.meta:
        with open(args.meta) as fh:
            meta.update(json.load(fh))
    total = pack(args.work, args.out, face, (w, s, e, n), meta)
    print(f"{total} tiles, {os.path.getsize(args.out)} bytes -> {args.out}")


if __name__ == "__main__":
    main()
