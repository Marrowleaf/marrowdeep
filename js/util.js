// Small shared helpers: seeded random (same valley every visit), painted
// low-resolution procedural textures, maths.
const T = window.THREE;

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
export const lerp = (a,b,t) => a + (b-a)*t;
export const smooth = (a,b,v) => { const t = clamp((v-a)/(b-a),0,1); return t*t*(3-2*t); };
export const dist2 = (x1,z1,x2,z2) => (x1-x2)**2 + (z1-z2)**2;

// A 64px painted texture: base colour, blotches, streaks. Nearest-neighbour
// so it crunches like a PS2 texture instead of smoothing out.
export function paintTex(base, blotches, opts={}) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = rng(opts.seed || 7);
  g.fillStyle = base; g.fillRect(0,0,64,64);
  for (let i=0;i<(opts.n||260);i++) {
    g.fillStyle = blotches[Math.floor(r()*blotches.length)];
    g.globalAlpha = .25 + r()*.55;
    const w = opts.streak ? 1+r()*2 : 2+r()*7, h = opts.streak ? 8+r()*30 : 2+r()*6;
    g.fillRect(r()*64, r()*64, w, h);
  }
  if (opts.planks) { g.globalAlpha=.8; g.fillStyle='rgba(30,20,10,.85)';
    for (let y=0;y<64;y+=16) g.fillRect(0,y,64,2); }
  if (opts.blocks) { g.globalAlpha=.75; g.fillStyle='rgba(20,18,16,.9)';
    for (let y=0;y<64;y+=16){ g.fillRect(0,y,64,2); for(let x=(y/16%2)*16;x<64;x+=32) g.fillRect(x,y,2,16);} }
  g.globalAlpha = 1;
  const t = new T.CanvasTexture(c);
  t.magFilter = T.NearestFilter; t.minFilter = T.NearestFilter;
  t.wrapS = t.wrapT = T.RepeatWrapping;  return t;
}
export const mat = (o) => new T.MeshLambertMaterial(o);
export function blobShadow(r=0.55, op=.38) {
  const m = new T.Mesh(new T.CircleGeometry(r, 12),
    new T.MeshBasicMaterial({ color:0x101008, transparent:true, opacity:op, depthWrite:false }));
  m.rotation.x = -Math.PI/2; m.position.y = .04; return m;
}
export const fmtCost = (cost, ITEMS) => Object.entries(cost).map(([k,v])=>`${v} ${ITEMS[k].name.toLowerCase()}`).join(' · ');
