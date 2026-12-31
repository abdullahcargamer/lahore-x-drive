// Fetches the game's packed files: counts the bytes for the loading bar, tries again when the internet drops, and unpacks without any loss.
import { SIZES } from './sizes.js';
export const seen = { got: 0, all: 0, show: null };
const early = new Map(), wait = ms => new Promise(r => setTimeout(r, ms));
async function pull(path) {
  const size = SIZES[path] || 0; seen.all += size; let mine = 0; const add = n => { mine += n; seen.got += n; seen.show?.(); };
  for (let go = 0; ; go++) try {
    const r = await fetch('./assets/' + path); if (!r.ok) throw new Error(`${path} is missing`); if (!r.body) { const b = await r.arrayBuffer(); add(size); return b; }
    const parts = [], rd = r.body.getReader(); let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; add(value.length); }
    const out = new Uint8Array(n); let o = 0; for (const q of parts) { out.set(q, o); o += q.length; } return out.buffer;
  } catch (e) { add(-mine); if (go === 3) { seen.all -= size; throw e; } await wait(600 * 2 ** go); }
}
export const ahead = path => { if (!early.has(path)) { const p = pull(path); p.catch(() => {}); early.set(path, p); } };
export function raw(path) { const p = early.get(path); if (p) { early.delete(path); return p.catch(() => pull(path)); } return pull(path); }
export const unzip = async b => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
// The numbers of a model are stored as steps from the one before, byte by byte: that packs far better. This turns them back.
export function undo(buf, meshes, steps) {
  const out = new Uint8Array(buf); let turn = 0;
  const seg = (at, n, comps, size, zig) => {
    if (at === undefined || !n || steps[turn++] === '0') return; const src = out.slice(at, at + n * comps * size), T = size === 4 ? Uint32Array : size === 2 ? Uint16Array : Uint8Array, dst = new T(n * comps); let o = 0;
    for (let c = 0; c < comps; c++) {
      let v = 0; const a = o, b = o + n, d = o + 2 * n, e = o + 3 * n; o += n * size;
      if (size === 4) for (let i = 0, k = c; i < n; i++, k += comps) { let s = src[a + i] | src[b + i] << 8 | src[d + i] << 16 | src[e + i] << 24; if (zig) s = s >>> 1 ^ -(s & 1); v = v + s | 0; dst[k] = v; }
      else if (size === 2) for (let i = 0, k = c; i < n; i++, k += comps) { v = v + (src[a + i] | src[b + i] << 8) & 65535; dst[k] = v; }
      else for (let i = 0, k = c; i < n; i++, k += comps) { v = v + src[a + i] & 255; dst[k] = v; }
    }
    out.set(new Uint8Array(dst.buffer), at);
  };
  for (const m of meshes) { const q = m.at; seg(q.p, m.verts, 3, 2); seg(q.n, m.verts, 3, 1); seg(q.u, m.verts, 2, 4); seg(q.a, m.verts - (m.a0 || 0), 2, 4); seg(q.i, m.tris * 3, 1, 4, true); }
  return buf;
}
