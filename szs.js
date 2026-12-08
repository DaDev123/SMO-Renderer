// Yaz0 + SARC. Works in browser and Node (no dependencies).
export function yaz0(src) {
  const v = new DataView(src.buffer, src.byteOffset, src.byteLength);
  if (v.getUint32(0) !== 0x59617a30) throw new Error('not Yaz0');
  const n = v.getUint32(4);
  const out = new Uint8Array(n);
  let s = 16, d = 0;
  while (d < n) {
    let code = src[s++];
    for (let i = 0; i < 8 && d < n; i++, code <<= 1) {
      if (code & 0x80) out[d++] = src[s++];
      else {
        const b1 = src[s++], b2 = src[s++];
        let from = d - (((b1 & 15) << 8) | b2) - 1;
        let len = b1 >> 4;
        len = len ? len + 2 : src[s++] + 18;
        while (len-- && d < n) out[d++] = out[from++];
      }
    }
  }
  return out;
}

export function sarc(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (v.getUint32(0) !== 0x53415243) throw new Error('not SARC');
  const bom = v.getUint16(6), le = bom === 0xfffe;
  const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
  const dataOff = u32(0x0c);
  const hdr = u16(4); // SARC header size (0x14)
  const sf = hdr; // SFAT starts after header
  const count = u16(sf + 6);
  const sfnt = sf + 0x0c + count * 0x10;
  const nameBase = sfnt + 8;
  const files = {};
  for (let i = 0; i < count; i++) {
    const e = sf + 0x0c + i * 0x10;
    const nameOff = u32(e + 4) & 0xffffff; // top byte flags
    const hasName = (u32(e + 4) >>> 24) !== 0;
    const start = u32(e + 8), end = u32(e + 12);
    let name = 'hash_' + u32(e).toString(16);
    if (hasName) {
      let p = nameBase + nameOff * 4, s = '';
      while (buf[p]) s += String.fromCharCode(buf[p++]);
      name = s;
    }
    files[name] = buf.subarray(dataOff + start, dataOff + end);
  }
  return files;
}

export function openSzs(bytes) {
  const head = bytes[0] === 0x59 ? yaz0(bytes) : bytes;
  return sarc(head);
}
