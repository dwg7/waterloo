// Read EqualTiles raster tiles from one .equat file and draw them as Web Mercator tiles for MapLibre.
// No dependencies. File layout: equat 0.1 (https://github.com/hfu/equat). Tile rules: EqualTiles SPEC by Kenji Yoshida.
// Limit: the data must lie in one equatorial HEALPix face (4..7) away from the polar caps.

const D2R = Math.PI / 180;
const F = 1 / 298.257223563, E2 = F * (2 - F), E = Math.sqrt(E2);
const q = s => (1 - E2) * (s / (1 - E2 * s * s) + Math.atanh(E * s) / E);
const QP = q(1);
/** z = sin(authalic latitude) from geodetic latitude in radians. */
const authalicZ = lat => q(Math.sin(lat)) / QP;
const geodeticLat = z => {
  let s = z;
  for (let i = 0; i < 3; i++) {
    const d = 1 - E2 * s * s;
    s -= ((q(s) - z * QP) * d * d) / (2 * (1 - E2));
  }
  return Math.asin(s) / D2R;
};

const spread = v => { let n = 0; for (let i = 0; i < 24; i++) n += ((v >> i) & 1) * 4 ** i; return n; };
export const tileId = (face, k, ix, iy) => 4 * 4 ** k - 4 + face * 4 ** k + spread(ix) + 2 * spread(iy);

const gunzip = async bytes =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

function parseDirectory(b) {
  let p = 0;
  const next = () => { let v = 0, m = 1, c; do { c = b[p++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
  const entries = Array.from({ length: next() }, () => ({}));
  let id = 0;
  for (const e of entries) e.id = (id += next());
  for (const e of entries) e.run = next();
  for (const e of entries) e.length = next();
  entries.forEach((e, i) => { const v = next(); e.offset = v === 0 && i > 0 ? entries[i - 1].offset + entries[i - 1].length : v - 1; });
  return entries;
}

function find(entries, id) {
  let lo = 0, hi = entries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].id <= id) lo = mid + 1; else hi = mid - 1;
  }
  const e = entries[hi];
  return e && (e.run === 0 || id < e.id + e.run) ? e : undefined;
}

/** Least-recently-used cache of promises. Failed promises are dropped so that they can be tried again. */
function cached(limit) {
  const map = new Map();
  return (key, make) => {
    let v = map.get(key);
    if (v) map.delete(key);
    else v = make().catch(err => { map.delete(key); throw err; });
    map.set(key, v);
    if (map.size > limit) map.delete(map.keys().next().value);
    return v;
  };
}

export class Equat {
  static async open(url) {
    const archive = new Equat(url);
    // Header, directories and metadata sit at the start of the file (about 220 KB here): read them once.
    let head = await archive.range(0, 262144);
    const dataOffset = Number(new DataView(head.buffer).getBigUint64(0x38, true));
    if (dataOffset > head.length) head = await archive.range(0, dataOffset);
    const v = new DataView(head.buffer);
    if (new TextDecoder().decode(head.subarray(0, 5)) !== "equat" || head[7] !== 1) throw new Error("not an equat 0.1 file");
    const u64 = o => Number(v.getBigUint64(o, true));
    archive.index = head;
    archive.leafOffset = u64(0x28);
    archive.dataOffset = u64(0x38);
    archive.minOrder = head[0x64];
    archive.maxOrder = head[0x65];
    archive.bounds = [0, 4, 8, 12].map(i => v.getInt32(0x66 + i, true) / 1e7);
    const mask = v.getUint16(0x7f, true);
    archive.face = Math.log2(mask);
    if (![4, 5, 6, 7].includes(archive.face)) throw new Error("only one equatorial face is supported");
    archive.root = parseDirectory(await gunzip(head.subarray(u64(0x08), u64(0x08) + u64(0x10))));
    const metaBytes = head.subarray(u64(0x18), u64(0x18) + u64(0x20));
    archive.metadata = JSON.parse(new TextDecoder().decode(await gunzip(metaBytes)));
    if (archive.metadata.lat !== "authalic" || archive.metadata.kind !== "raster") throw new Error("needs an authalic raster bundle");
    return archive;
  }

  constructor(url) {
    this.url = url;
    this.queue = [];
    this.leaf = cached(64);
    this.pixels = cached(96); // decoded 512 px tiles, about 1 MB each
  }

  async range(offset, length) {
    const abort = new AbortController();
    // no-store: a browser may otherwise make range requests to one URL wait for each other in its HTTP cache.
    const res = await fetch(this.url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal: abort.signal, cache: "no-store" });
    // A server or cache that answers 200 would send the whole multi-GB file. Stop at once.
    if (res.status !== 206) { abort.abort(); throw new Error(`range request answered ${res.status}`); }
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Like range(), but requests made at about the same time and lying close in the file become one. */
  read(offset, length) {
    return new Promise((resolve, reject) => {
      if (!this.queue.length) setTimeout(() => this.flush(), 10);
      this.queue.push({ offset, length, resolve, reject });
    });
  }

  flush() {
    const jobs = this.queue.sort((a, b) => a.offset - b.offset);
    this.queue = [];
    const groups = [];
    for (const job of jobs) {
      const g = groups.at(-1), end = job.offset + job.length;
      // Reading a small gap costs less than one more round trip. Keep one request below 4 MB.
      if (g && job.offset - g.end <= 131072 && end - g.start <= 4194304) { g.end = Math.max(g.end, end); g.jobs.push(job); }
      else groups.push({ start: job.offset, end, jobs: [job] });
    }
    for (const g of groups) {
      this.range(g.start, g.end - g.start).then(
        bytes => g.jobs.forEach(j => j.resolve(bytes.subarray(j.offset - g.start, j.offset - g.start + j.length))),
        error => g.jobs.forEach(j => j.reject(error)));
    }
  }

  async entry(id) {
    let e = find(this.root, id);
    if (e && e.run === 0) {
      const { offset, length } = e;
      const start = this.leafOffset + offset;
      const leaf = await this.leaf(offset, async () => parseDirectory(await gunzip(this.index.subarray(start, start + length))));
      e = find(leaf, id);
    }
    return e;
  }

  /** RGBA bytes of one tile (row 0 = south), or null where the file has no tile. */
  tile(k, ix, iy) {
    const id = tileId(this.face, k, ix, iy);
    return this.pixels(id, async () => {
      const e = await this.entry(id);
      if (!e) return null;
      const blob = new Blob([await this.read(this.dataOffset + e.offset, e.length)], { type: "image/webp" });
      const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
      const ctx = new OffscreenCanvas(512, 512).getContext("2d", { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return ctx.getImageData(0, 0, 512, 512).data;
    });
  }

  /** The order whose pixels are closest in size to the pixels of a 512 px Mercator tile at zoom z. */
  orderFor(z, lat) {
    const faceSide = 6371007 * Math.sqrt(Math.PI / 3);
    const mercatorPixel = (40075017 * Math.cos(lat * D2R)) / (2 ** z * 512);
    return Math.max(this.minOrder, Math.min(this.maxOrder, Math.round(Math.log2(faceSide / mercatorPixel)) - 9));
  }

  /** One 512 px Web Mercator tile as ImageData. */
  async mercator(z, x, y) {
    const S = 512, out = new ImageData(S, S);
    const merc = v => Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / 2 ** z)));
    const lonAt = v => (v / 2 ** z) * 2 * Math.PI - Math.PI;
    const [w, s, e, n] = this.bounds;
    if (lonAt(x + 1) < w * D2R || lonAt(x) > e * D2R || merc(y) < s * D2R || merc(y + 1) > n * D2R) return out;

    const k = this.orderFor(z, merc(y + 0.5) / D2R), N = 2 ** (k + 9);
    // Face coordinates: x = 0.5 + b + a, y = 0.5 + b - a. "a" depends on longitude only, "b" on latitude only.
    const a = i => lonAt(x + i) / (Math.PI / 2) - (this.face - 4);
    const b = j => authalicZ(merc(y + j)) * 0.75;
    const A = Float64Array.from({ length: S }, (_, c) => a((c + 0.5) / S) * N);
    const B = Float64Array.from({ length: S }, (_, r) => (0.5 + b((r + 0.5) / S)) * N - 0.5);

    // In (x - y, x + y) this Mercator tile is an upright rectangle, so the overlap test is exact.
    const u0 = 2 * a(0), u1 = 2 * a(1), v0 = 1 + 2 * b(1), v1 = 1 + 2 * b(0), side = 2 ** k;
    const tiles = new Map(), wanted = [];
    const lowX = Math.floor(((v0 + u0) / 2) * side - 0.01), highX = Math.floor(((v1 + u1) / 2) * side + 0.01);
    const lowY = Math.floor(((v0 - u1) / 2) * side - 0.01), highY = Math.floor(((v1 - u0) / 2) * side + 0.01);
    for (let iy = lowY; iy <= highY; iy++) {
      for (let ix = lowX; ix <= highX; ix++) {
        const pad = 1 / 512;
        const tu0 = (ix - iy - 1 - pad) / side, tu1 = (ix - iy + 1 + pad) / side;
        const tv0 = (ix + iy - pad) / side, tv1 = (ix + iy + 2 + pad) / side;
        if (tu1 < u0 || tu0 > u1 || tv1 < v0 || tv0 > v1) continue;
        wanted.push(this.tile(k, ix, iy).then(data => { if (data) tiles.set(ix * 0x40000 + iy, data); }));
      }
    }
    await Promise.all(wanted);
    if (!tiles.size) return out;

    const d = out.data;
    let lastKey = -1, lastData;
    for (let r = 0, o = 0; r < S; r++) {
      for (let c = 0; c < S; c++, o += 4) {
        const gx = B[r] + A[c], gy = B[r] - A[c];
        const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
        let red = 0, green = 0, blue = 0, alpha = 0;
        for (let n4 = 0; n4 < 4; n4++) {
          const px = i + (n4 & 1), py = j + (n4 >> 1);
          const key = (px >> 9) * 0x40000 + (py >> 9);
          if (key !== lastKey) { lastKey = key; lastData = tiles.get(key); }
          if (!lastData) continue;
          const p = ((py & 511) * 512 + (px & 511)) * 4;
          const wa = (n4 & 1 ? fx : 1 - fx) * (n4 >> 1 ? fy : 1 - fy) * lastData[p + 3];
          red += lastData[p] * wa; green += lastData[p + 1] * wa; blue += lastData[p + 2] * wa; alpha += wa;
        }
        if (alpha > 0) { d[o] = red / alpha; d[o + 1] = green / alpha; d[o + 2] = blue / alpha; d[o + 3] = alpha; }
      }
    }
    return out;
  }

  /** Outlines of the EqualTiles tiles of order k around a box (degrees), for showing the grid. */
  grid(k, [w, s, e, n]) {
    const side = 2 ** k, features = [];
    const xy = (lon, lat) => {
      const a = (lon * D2R) / (Math.PI / 2) - (this.face - 4), b = authalicZ(lat * D2R) * 0.75;
      return [0.5 + b + a, 0.5 + b - a];
    };
    const lonlat = (x, y) => [((x - y) * 45) + (this.face - 4) * 90, geodeticLat(((x + y - 1) * 2) / 3)];
    const c = [xy(w, s), xy(w, n), xy(e, s), xy(e, n)];
    const lo = i => Math.max(0, Math.floor(Math.min(...c.map(p => p[i])) * side));
    const hi = i => Math.min(side - 1, Math.floor(Math.max(...c.map(p => p[i])) * side));
    if ((hi(0) - lo(0)) * (hi(1) - lo(1)) > 4000) return { type: "FeatureCollection", features };
    for (let ix = lo(0); ix <= hi(0); ix++) {
      for (let iy = lo(1); iy <= hi(1); iy++) {
        const ring = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]].map(([i, j]) => lonlat((ix + i) / side, (iy + j) / side));
        features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring } });
      }
    }
    return { type: "FeatureCollection", features };
  }
}

/** MapLibre protocol handler for "equat://{z}/{x}/{y}". */
export const protocol = archive => async params => {
  const [z, x, y] = params.url.slice("equat://".length).split("/").map(Number);
  return { data: await createImageBitmap(await archive.mercator(z, x, y)) };
};
