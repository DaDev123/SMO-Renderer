// Load a Super Mario Odyssey outfit from its .szs archives.
//   const outfit = loadOutfit({ 'MarioSpaceSuit.szs': Uint8Array, 'MarioSpaceSuitHead.szs': Uint8Array, ... });
//   Mix and match: loadOutfit(files, { head: 'MarioGunmanHead' }) wears that head/cap on whichever body is in `files`.
//   outfit.parts['MarioSpaceSuit'].meshes      -> flat arrays (positions, normals, uv0, joints, weights, indices, ...)
//   outfit.parts['MarioSpaceSuit'].model       -> skeleton + shapes + materials
//   outfit.resolveTexture(partName, 'MarioSpaceSuitBody_alb') -> BNTX texture (call .decode() for RGBA pixels)
import { openSzs } from './szs.js';
import { parseBfres, shapeToMesh } from './bfres.js';
import { parseBntx } from './bntx.js';
import { parseByml } from './byml.js';

// Outfits reuse some of Mario's own files (MarioEye, MarioFace, MarioHandL...). These are the originals.
export const ORIGINAL_PARTS = ['Mario', 'MarioHead', 'MarioFace', 'MarioHandL', 'MarioHandR', 'MarioEye'];
// attachment used when no body archive is loaded (same values the game's body archives carry)
const fixDefault = (JointName, X, Y, Z) => ({ JointName, LocalRotate: { X, Y, Z } });
const FIX = {
  Head: fixDefault('Head', 0, 270, 180), Face: fixDefault('Head', 0, 270, 180), Eye: fixDefault('Head', 0, 270, 180),
  HandL: fixDefault('HandL', 0, 90, 0), HandR: fixDefault('HandR', 0, 90, 0), Helmet: fixDefault('Spine2', 90, 270, 180),
};

// Which model fills each slot, read from the body's InitSubActor.byml and InitPartsFixInfo*.byml.
// status: 'loaded' (use that archive), 'original' (the outfit keeps Mario's own file), 'missing' (needed but not supplied)
export function resolveSlots(parts, opts = {}) {
  // "...2D" is the flat model for the 8-bit sections, never worn
  const list = Object.values(parts).filter(p => p.model && p.meshes.length && !/2D$/.test(p.name));
  const bones = p => p.model.skeleton.bones.map(b => b.name);
  const body = list.find(p => p.config.InitCostumeInfoBody) || list.find(p => bones(p).includes('Hip')) || null;
  const own = p => !ORIGINAL_PARTS.includes(p.name); // the outfit's own files win over Mario's originals that were loaded alongside
  // opts.head: use this model as the head/cap even though another outfit's body is loaded (mix & match: Space Suit body + Gunman cap)
  const head = (opts.head && list.find(p => p.name === opts.head)) || list.find(p => own(p) && p.config.InitCostumeInfoHead) || list.find(p => own(p) && /Head$/.test(p.name)) || list.find(p => p.config.InitCostumeInfoHead) || list.find(p => /Head$/.test(p.name)) || null;
  const refs = {};
  for (const c of body?.config.InitSubActor?.CreatorList || []) if (c.ClassName === 'PartsModel') refs[c.FixFileSuffixName] = c.ModelName;
  const slots = {};
  if (body) slots.Body = { model: body.name, status: 'loaded', fix: null };
  const fix = k => body?.config['InitPartsFixInfo' + k] || FIX[k];
  if (head) slots.Head = { model: head.name, status: 'loaded', fix: fix('Head') };
  for (const k of ['Face', 'HandL', 'HandR', 'Eye']) {
    let name = refs[k];
    const mine = body && list.find(p => p.name === body.name + k); // e.g. MarioSpaceSuitFace
    const refIsOwnLoaded = name && parts[name]?.model && !ORIGINAL_PARTS.includes(name); // the body explicitly names one of the outfit's own loaded files
    if (mine && !refIsOwnLoaded) name = mine.name; // <Body><Slot> convention only applies when the body doesn't name its own file
    if (!name) { // no body to say which: take a loaded model whose name ends with the slot name
      const found = list.filter(p => p.name.endsWith(k));
      name = (found.find(p => head && p.name === head.name.replace(/Head$/, k)) || found[0])?.name;
    }
    if (!name) continue;
    const status = parts[name]?.model ? 'loaded' : ORIGINAL_PARTS.includes(name) ? 'original' : 'missing';
    slots[k] = { model: name, status, fix: fix(k) };
  }
  // every other sub-actor of the body and head (tail, cape, ...), including sub-actors of sub-actors
  const subs = [], used = new Set(Object.values(slots).map(s => s.model));
  // with a head chosen separately, the body's own head (and anything else it names for the Head slot) is simply not worn
  if (opts.head && head) for (const n of [refs.Head, body && body.name + 'Head']) if (n && n !== head.name) used.add(n);
  const walk = host => {
    for (const c of parts[host]?.config.InitSubActor?.CreatorList || []) {
      const name = c.ModelName;
      if (!name || c.ClassName === 'SilhouetteModel' || used.has(name)) continue;
      used.add(name);
      const status = parts[name]?.model ? 'loaded' : ORIGINAL_PARTS.includes(name) ? 'original' : 'missing';
      const suffix = c.FixFileSuffixName || '';
      subs.push({ model: name, host, status, fix: parts[host].config['InitPartsFixInfo' + suffix] || null });
      walk(name);
    }
  };
  for (const k of ['Body', 'Head', 'Face', 'HandL', 'HandR']) if (slots[k]?.status === 'loaded') walk(slots[k].model);
  // models nothing refers to (a helmet the game spawns from code, an alternate face...): returned so they can be offered
  const spare = [];
  for (const p of list) {
    if (used.has(p.name) || /Cap$/.test(p.name)) continue; // "...Cap" is the thrown Cappy, not something worn
    const suffix = ['Helmet', 'Face', 'HandL', 'HandR', 'Head'].find(k => p.name.endsWith(k));
    const own = Object.keys(body?.config || {}).find(k => k.startsWith('InitPartsFixInfo') && k.length > 16 && p.name.endsWith(k.slice(16)));
    spare.push({ model: p.name, host: body?.name || head?.name || null, fix: own ? body.config[own] : suffix ? fix(suffix) : null });
  }
  return { slots, subs, spare, unused: list.filter(p => !used.has(p.name)).map(p => p.name) };
}

const ROLE = { alb: 'albedo', nrm: 'normal', rgh: 'roughness', mtl: 'metalness', emm: 'emission', sss: 'sss', msk: 'mask', a0: 'albedo', n0: 'normal' };
export const textureRole = name => ROLE[(name.split('_').pop() || '').toLowerCase()] || 'other';

export function loadOutfit(files, opts = {}) {
  const parts = {}, globalTex = {}, extras = {};
  for (const [fname, bytes] of Object.entries(files)) {
    const arc = openSzs(bytes), config = {};
    for (const [inner, data] of Object.entries(arc)) {
      if (!inner.endsWith('.byml')) continue;
      try { config[inner.replace(/\.byml$/, '')] = parseByml(data); } catch (e) { /* kept raw in extras */ }
    }
    for (const [inner, data] of Object.entries(arc)) {
      if (!inner.endsWith('.bfres')) { extras[fname + '/' + inner] = data; continue; } // .byml parameter files, kept raw
      const bf = parseBfres(data), name = inner.replace(/\.bfres$/, '');
      const textures = {};
      for (const [en, ed] of Object.entries(bf.externalFiles)) {
        if (!en.endsWith('.bntx')) continue;
        for (const t of parseBntx(ed)) { textures[t.name] = t; if (!(t.name in globalTex)) globalTex[t.name] = t; }
      }
      const model = bf.models[0] || null;
      parts[name] = {
        name, archive: fname, model, textures, config,
        meshes: model ? model.shapes.map(s => shapeToMesh(s, model.skeleton)) : [],
      };
    }
  }
  // Several archives can hold different textures with the same name (e.g. MarioHair_alb in the Face and in the
  // Head texture pack). Order: the part's own textures, then its texture pack ("<Part>Texture", HandL/HandR share
  // "<Hand>Texture"), then any archive (first loaded wins; see `collisions`).
  const resolveTexture = (part, name) => {
    const packs = [part, parts[part]?.config.InitModel?.TextureArc, part + 'Texture', part.replace(/[LR]$/, '') + 'Texture', part.replace(/(Cap|Helmet|Face)$/, 'Head') + 'Texture'];
    for (const k of packs) if (parts[k] && parts[k].textures[name]) return parts[k].textures[name];
    return globalTex[name] || null;
  };
  const collisions = {};
  for (const p of Object.values(parts)) for (const t of Object.values(p.textures)) {
    const c = (collisions[t.name] = collisions[t.name] || []);
    c.push(p.name + ' (' + t.width + 'x' + t.height + ' ' + t.formatName + ')');
  }
  for (const k of Object.keys(collisions)) if (collisions[k].length < 2) delete collisions[k];
  // for every mesh: its material, texture names by role, and the resolved textures
  for (const p of Object.values(parts)) {
    if (!p.model) continue;
    for (const m of p.meshes) {
      const mat = p.model.materials[m.materialIndex];
      m.material = mat.name; m.textures = {};
      m.info = mat;
      mat.textures.forEach((tn, i) => {
        const smp = mat.samplers[i];
        let role = textureRole(tn);
        if (role === 'other') role = { _a0: 'albedo', _n0: 'normal' }[smp?.name] || role;
        if (!m.textures[role] || smp?.name === '_a0') m.textures[role] = { name: tn, texture: resolveTexture(p.name, tn), sampler: smp };
      });
    }
  }
  return { parts, textures: globalTex, resolveTexture, collisions, extras, ...resolveSlots(parts, opts) };
}