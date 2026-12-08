// BYML (Nintendo binary YAML, v1-v4) reader
export function parseByml(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const le = u8[0] === 0x59 && u8[1] === 0x42;
  if (!le && !(u8[0] === 0x42 && u8[1] === 0x59)) throw new Error('not BYML');
  const u32 = o => v.getUint32(o, le);
  const u24 = o => le ? u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) : (u8[o] << 16) | (u8[o + 1] << 8) | u8[o + 2];
  const td = new TextDecoder();
  const table = o => {
    if (!o) return [];
    const n = u24(o + 1), out = [];
    for (let i = 0; i < n; i++) { const s = o + u32(o + 4 + i * 4); let e = s; while (u8[e]) e++; out.push(td.decode(u8.subarray(s, e))); }
    return out;
  };
  const keys = table(u32(4)), strings = table(u32(8));
  const value = (type, o, depth) => {
    if (type === 0xa0) return strings[u32(o)];
    if (type === 0xc0 || type === 0xc1) return node(u32(o), depth + 1);
    if (type === 0xd0) return !!u32(o);
    if (type === 0xd1) return v.getInt32(o, le);
    if (type === 0xd2) return v.getFloat32(o, le);
    if (type === 0xd3) return u32(o);
    return null;
  };
  const node = (o, depth) => {
    if (!o || depth > 32) return null;
    const type = u8[o], n = u24(o + 1);
    if (type === 0xc0) {
      const base = o + 4 + ((n + 3) & ~3), out = [];
      for (let i = 0; i < n; i++) out.push(value(u8[o + 4 + i], base + i * 4, depth));
      return out;
    }
    if (type === 0xc1) {
      const out = {};
      for (let i = 0; i < n; i++) { const e = o + 4 + i * 8; out[keys[u24(e)]] = value(u8[e + 3], e + 4, depth); }
      return out;
    }
    return null;
  };
  return node(u32(12), 0);
}
