// usage: node test.mjs path/to/folder-with-szs-files
import fs from 'fs';
import path from 'path';
import { loadOutfit } from './outfit.js';
const dir = process.argv[2] || '.';
const files = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.szs'))) files[f] = new Uint8Array(fs.readFileSync(path.join(dir, f)));
const o = loadOutfit(files);
for (const p of Object.values(o.parts)) {
  console.log(p.name, p.model ? `bones=${p.model.skeleton.bones.length}` : '', `textures=${Object.keys(p.textures).length}`);
  for (const m of p.meshes) {
    const miss = Object.values(m.textures).filter(t => !t.texture).map(t => t.name);
    console.log('   ', m.name, `v=${m.positions.length / 3} tris=${m.indices.length / 3}`, Object.keys(m.textures).join(','), miss.length ? 'MISSING ' + miss : '');
    for (const t of Object.values(m.textures)) t.texture && t.texture.decode(0);
  }
}
console.log('texture name collisions:', Object.keys(o.collisions));
