// The valley itself. One streamed-region-shaped module: when the continent
// arrives, regions like this one load in chunks around the player, each with
// its own terrain function, scatter and landmarks. Hand-placed landmarks,
// seeded procedural filler between them.
import { rng, clamp, lerp, smooth, dist2, paintTex, mat, blobShadow } from './util.js';
const T = window.THREE;

export const CAMP = { x: 2, z: 16 };
export const MINE = { x: 30, z: -44 };
export const STONES = { x: -38, z: -16 };
export const TOWER = { x: 37, z: 31 };

export const riverX = z => -19 + 7 * Math.sin(z / 17) + 3 * Math.sin(z / 6.5);
export const riverDist = (x, z) => Math.abs(x - riverX(z));

const PATHS = [
  [[CAMP.x, CAMP.z], [10, 2], [18, -14], [24, -30], [MINE.x, MINE.z + 3]],
  [[CAMP.x, CAMP.z], [-6, 18], [-14, 20]],
  [[CAMP.x, CAMP.z], [14, 22], [26, 27], [TOWER.x - 3, TOWER.z]],
  [[-14, 20], [-24, 8], [-32, -6], [STONES.x + 3, STONES.z]],
];
function segDist(x, z, a, b) {
  const vx = b[0]-a[0], vz = b[1]-a[1], wx = x-a[0], wz = z-a[1];
  const t = clamp((wx*vx + wz*vz) / (vx*vx + vz*vz), 0, 1);
  return Math.hypot(x - (a[0]+vx*t), z - (a[1]+vz*t));
}
export function pathDist(x, z) {
  let d = 1e9;
  for (const p of PATHS) for (let i=0;i<p.length-1;i++) d = Math.min(d, segDist(x,z,p[i],p[i+1]));
  return d;
}

export function terrainH(x, z) {
  const d = Math.max(Math.abs(x), Math.abs(z));
  const rim = smooth(50, 92, d);
  let h = rim * rim * 26 + rim * (Math.sin(x*.16) * Math.cos(z*.13) * 5 + Math.sin((x+z)*.07) * 4);
  h += (1 - rim) * (Math.sin(x*.09+2) * Math.cos(z*.07) * 1.1 + Math.sin(x*.23) * Math.sin(z*.19) * .35);
  h += smooth(30, 52, Math.hypot(x-44, z+40) < 60 ? 52 - Math.hypot(x-44, z+40) : 0) * 0; // reserved
  // gentle rise to the mine bench and tower knoll
  h += 2.2 * Math.exp(-dist2(x,z,MINE.x,MINE.z) / 500);
  h += 3.0 * Math.exp(-dist2(x,z,TOWER.x,TOWER.z) / 420);
  // river channel
  const rd = riverDist(x, z);
  h = lerp(-1.15, h, smooth(1.6, 6.5, rd));
  // flat, lived-in ground at camp and the mine mouth
  h = lerp(0, h, smooth(7, 16, Math.hypot(x-CAMP.x, z-CAMP.z)));
  const mh = 2.0;
  h = lerp(mh, h, smooth(5, 13, Math.hypot(x-MINE.x, z-(MINE.z+4))));
  return h;
}

export const TEX = {};
function makeTex() {
  if (TEX.wood) return TEX;
  TEX.wood   = paintTex('#6b4e2e', ['#54391d','#7d5f38','#452d15'], { streak:true, seed:11 });
  TEX.planks = paintTex('#8a6a40', ['#75572f','#9a7a4c','#634823'], { streak:true, planks:true, seed:12 });
  TEX.stone  = paintTex('#6e6a63', ['#59554e','#82807a','#4a4741','#77705f'], { seed:13 });
  TEX.blocks = paintTex('#716c62', ['#5b564d','#858075','#4e4a42'], { blocks:true, seed:14 });
  TEX.roof   = paintTex('#5d4a2c', ['#4a3a20','#71603a','#3c2f18'], { streak:true, seed:15 });
  TEX.canvas = paintTex('#9a8a68', ['#857552','#aca07c','#75664a'], { seed:16 });
  TEX.dark   = paintTex('#3d3a38', ['#2c2a28','#4e4a45','#57504a'], { seed:17 });
  return TEX;
}

export function buildValley() {
  makeTex();
  const g = new T.Group();
  const R = rng(20261217);
  const colliders = []; // {x,z,r} circles

  // ---- terrain, vertex-painted: moss, worn path, mud, scree, cliff rock
  const SIZE = 230, SEG = 138;
  const geo = new T.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI/2);
  const pos = geo.attributes.position, colors = [];
  const cGrass=new T.Color(0x46582f), cMoss=new T.Color(0x35452e), cDry=new T.Color(0x64643e),
        cPath=new T.Color(0x74603f), cMud=new T.Color(0x4c3c29), cRock=new T.Color(0x5b564f),
        cScree=new T.Color(0x7d7668), cSnow=new T.Color(0xb9bcb4), tmp=new T.Color();
  const vr = rng(99);
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i), z=pos.getZ(i), h=terrainH(x,z);
    pos.setY(i,h);
    const slope = Math.abs(terrainH(x+1.6,z)-h) + Math.abs(terrainH(x,z+1.6)-h);
    tmp.copy(cGrass).lerp(cMoss, .5+.5*Math.sin(x*.21+z*.17)).lerp(cDry, clamp(vr()*.7-.15,0,1)*.5);
    if (h > 3.2) tmp.lerp(cScree, smooth(3.2, 8, h));
    if (slope > .85) tmp.lerp(cRock, smooth(.85, 2.4, slope));
    if (h > 17) tmp.lerp(cSnow, smooth(17, 26, h)*.8);
    const rd = riverDist(x,z);
    if (rd < 5) tmp.lerp(cMud, smooth(5, 2, rd));
    const pd = pathDist(x,z);
    if (pd < 1.9 && h < 6) tmp.lerp(cPath, smooth(1.9, .6, pd)*.92);
    const j = .92 + vr()*.16;
    colors.push(tmp.r*j, tmp.g*j, tmp.b*j);
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  g.add(new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors:true, flatShading:true })));

  // ---- river ribbon + pond
  const waterMat = new T.MeshLambertMaterial({ color:0x274b58, transparent:true, opacity:.88 });
  const wpts = [];
  for (let z=-78; z<=78; z+=3) wpts.push(z);
  const wgeo = new T.BufferGeometry(); const wp=[], wi=[];
  wpts.forEach((z,i)=>{ const x=riverX(z); const y=Math.min(terrainH(x,z)+.8, -.05) + (Math.abs(z)>58? (Math.abs(z)-58)*.12:0);
    wp.push(x-2.3,y,z, x+2.3,y,z);
    if(i<wpts.length-1){ const a=i*2; wi.push(a,a+1,a+2, a+1,a+3,a+2);} });
  wgeo.setAttribute('position', new T.Float32BufferAttribute(wp,3));
  wgeo.setIndex(wi); wgeo.computeVertexNormals();
  const river = new T.Mesh(wgeo, waterMat); g.add(river);

  // waterfall where the river leaves the north cliffs
  const fall = new T.Mesh(new T.PlaneGeometry(4.5, 15, 1, 6),
    new T.MeshLambertMaterial({ color:0x9db8bc, transparent:true, opacity:.65, side:T.DoubleSide }));
  fall.position.set(riverX(-66), 7, -68); fall.rotation.y = .2; g.add(fall);

  // ---- forest: instanced pines and broadleaf, individually fellable
  const trees = [];
  let guard = 0;
  while (trees.length < 240 && guard++ < 4000) {
    const x=(R()*2-1)*72, z=(R()*2-1)*72, h=terrainH(x,z);
    if (h>7 || h<-0.4 || riverDist(x,z)<5.5 || pathDist(x,z)<4.6) continue;
    if (Math.hypot(x-CAMP.x,z-CAMP.z)<16 || Math.hypot(x-MINE.x,z-MINE.z)<10 ||
        Math.hypot(x-STONES.x,z-STONES.z)<9 || Math.hypot(x-TOWER.x,z-TOWER.z)<8) continue;
    if (trees.some(t=>dist2(x,z,t.x,t.z)<9)) continue;
    trees.push({ id:trees.length, x, z, h, s:.75+R()*.55, rot:R()*6.28, pine:R()<.62, hp:4 });
  }
  const trunkM = mat({ map:TEX.wood });
  const pineM = mat({ color:0x273a24, flatShading:true });
  const leafM = mat({ color:0x3a4c26, flatShading:true });
  const trunks = new T.InstancedMesh(new T.CylinderGeometry(.13,.22,3.2,6), trunkM, trees.length);
  const canA = new T.InstancedMesh(new T.ConeGeometry(1.25,3.6,7), pineM, trees.length);
  const canB = new T.InstancedMesh(new T.IcosahedronGeometry(1.2,0), leafM, trees.length);
  const blobs = new T.InstancedMesh(new T.CircleGeometry(1.1,10),
    new T.MeshBasicMaterial({color:0x101008,transparent:true,opacity:.3,depthWrite:false}), trees.length);
  const M=new T.Matrix4(), Q=new T.Quaternion(), E=new T.Euler(), V=new T.Vector3(), S=new T.Vector3();
  function treeMatrix(t, alive=true) {
    const s = alive ? t.s : 0.0001;
    E.set(0,t.rot,0); Q.setFromEuler(E);
    M.compose(V.set(t.x,t.h+1.6*s,t.z), Q, S.set(s,s,s)); trunks.setMatrixAt(t.id,M);
    if (t.pine) {
      M.compose(V.set(t.x,t.h+4.6*s,t.z), Q, S.set(s,s,s)); canA.setMatrixAt(t.id,M);
      M.compose(V.set(t.x,-50,t.z), Q, S.set(.0001,.0001,.0001)); canB.setMatrixAt(t.id,M);
    } else {
      M.compose(V.set(t.x,t.h+4.1*s,t.z), Q, S.set(s,s*1.15,s)); canB.setMatrixAt(t.id,M);
      M.compose(V.set(t.x,-50,t.z), Q, S.set(.0001,.0001,.0001)); canA.setMatrixAt(t.id,M);
    }
    E.set(-Math.PI/2,0,0); Q.setFromEuler(E);
    M.compose(V.set(t.x+.4,t.h+.05,t.z+.3), Q, S.set(alive?t.s:.0001,alive?t.s:.0001,1)); blobs.setMatrixAt(t.id,M);
    trunks.instanceMatrix.needsUpdate = canA.instanceMatrix.needsUpdate =
    canB.instanceMatrix.needsUpdate = blobs.instanceMatrix.needsUpdate = true;
  }
  trees.forEach(t=>{ treeMatrix(t); colliders.push({x:t.x,z:t.z,r:.42,tree:t.id}); });
  g.add(trunks, canA, canB, blobs);

  // grass tufts and scattered rock, instanced
  const tufts = new T.InstancedMesh(new T.ConeGeometry(.32,.7,5), mat({color:0x55663a,flatShading:true}), 700);
  let ti=0; guard=0;
  while (ti<700 && guard++<6000) { const x=(R()*2-1)*66,z=(R()*2-1)*66,h=terrainH(x,z);
    if(h>6||h<-.3||riverDist(x,z)<3) continue;
    E.set((R()-.5)*.3,R()*6.28,(R()-.5)*.3); Q.setFromEuler(E); const s=.7+R();
    M.compose(V.set(x,h+.3,z),Q,S.set(s,s,s)); tufts.setMatrixAt(ti++,M); }
  tufts.count=ti; g.add(tufts);
  const rocks = new T.InstancedMesh(new T.IcosahedronGeometry(.7,0), mat({map:TEX.stone,flatShading:true}), 130);
  ti=0; guard=0;
  while (ti<130 && guard++<3000) { const x=(R()*2-1)*80,z=(R()*2-1)*80,h=terrainH(x,z);
    if(riverDist(x,z)<3.4||pathDist(x,z)<2.6) continue;
    E.set(R()*3,R()*3,R()*3); Q.setFromEuler(E); const s=.4+R()*1.2;
    M.compose(V.set(x,h+.2*s,z),Q,S.set(s,s*.75,s)); rocks.setMatrixAt(ti++,M);
    if (s>1.3) colliders.push({x,z,r:.6*s}); }
  rocks.count=ti; g.add(rocks);

  // ---- ore outcrops
  const nodes = [];
  const oreLook = {
    stone:{ c:0x7a766e, speck:0x9a968c }, coal:{ c:0x55524e, speck:0x17171a },
    copperOre:{ c:0x6e6258, speck:0x3f8a74 }, ironOre:{ c:0x6a5a4e, speck:0x9c5a34 },
  };
  function addNode(kind,x,z) {
    const h=terrainH(x,z), grp=new T.Group(); grp.position.set(x,h,z);
    const look=oreLook[kind];
    const base=new T.Mesh(new T.IcosahedronGeometry(1.05,0), mat({map:TEX.stone,color:look.c,flatShading:true}));
    base.scale.set(1.25,.95,1.1); base.position.y=.55; base.rotation.y=R()*6.28; grp.add(base);
    const side=new T.Mesh(new T.IcosahedronGeometry(.6,0), base.material);
    side.position.set(.95,.3,.4); grp.add(side);
    const speckM=mat({color:look.speck,flatShading:true, emissive:kind==='copperOre'?0x0a2a20:0x000000});
    for(let i=0;i<9;i++){ const s=new T.Mesh(new T.IcosahedronGeometry(.14+R()*.1,0),speckM);
      const a=R()*6.28; s.position.set(Math.cos(a)*.95,.35+R()*.85,Math.sin(a)*.85); grp.add(s); }
    grp.add(blobShadow(1.35,.32));
    g.add(grp);
    const n={ id:nodes.length, kind, x, z, h, hp: kind==='stone'?6:5, maxHp: kind==='stone'?6:5, grp, base };
    nodes.push(n); colliders.push({x,z,r:1.05,node:n.id}); return n;
  }
  const scatter=(kind,n,cx,cz,rad)=>{ let placed=0,tries=0;
    while(placed<n&&tries++<500){ const a=R()*6.28,d=4+R()*rad,x=cx+Math.cos(a)*d,z=cz+Math.sin(a)*d,h=terrainH(x,z);
      if(h>8||riverDist(x,z)<5||pathDist(x,z)<3||Math.hypot(x-CAMP.x,z-CAMP.z)<8) continue;
      if(nodes.some(o=>dist2(x,z,o.x,o.z)<16)) continue;
      addNode(kind,x,z); placed++; } };
  scatter('stone',14,6,-6,42); scatter('stone',6,MINE.x,MINE.z+8,16);
  scatter('coal',7,MINE.x-6,MINE.z+10,20); scatter('coal',3,40,6,14);
  scatter('copperOre',7,26,-26,20); scatter('copperOre',3,-30,34,14);
  scatter('ironOre',5,42,-30,16); scatter('ironOre',3,TOWER.x,TOWER.z-8,14);

  // ---- starting camp: tent, crates, broken cart, fire ring stones
  const camp=new T.Group(); camp.position.set(CAMP.x,0,CAMP.z);
  const tent=new T.Mesh(new T.ConeGeometry(2.1,2.3,6), mat({map:TEX.canvas,flatShading:true}));
  tent.position.set(-3.4,1.15,-1); tent.rotation.y=.5; camp.add(tent);
  const pole=new T.Mesh(new T.CylinderGeometry(.05,.05,3,5),trunkM); pole.position.set(-3.4,1.6,-1); camp.add(pole);
  [[2.6,-2.2,.9],[3.5,-1.4,.7],[2.9,-2.1,.65]].forEach(([x,z,s],i)=>{
    const c=new T.Mesh(new T.BoxGeometry(s,s,s),mat({map:TEX.planks}));
    c.position.set(x, i===2?1.15:s/2, z); c.rotation.y=R()*.8; camp.add(c); });
  const bed=new T.Mesh(new T.BoxGeometry(1,0.22,2.1),mat({color:0x6e3f34}));
  bed.position.set(-1.2,.12,2.4); bed.rotation.y=.3; camp.add(bed);
  // broken cart at the ford end of camp
  const bc=new T.Group(); bc.position.set(5.5,0,3); bc.rotation.set(0,-.7,.14);
  const tray=new T.Mesh(new T.BoxGeometry(1.4,.5,2.2),mat({map:TEX.planks})); tray.position.y=.75; bc.add(tray);
  [[-.8,.6],[.8,.6]].forEach(([x,z])=>{ const w=new T.Mesh(new T.CylinderGeometry(.55,.55,.1,10),trunkM);
    w.rotation.z=Math.PI/2; w.position.set(x,.55,z); bc.add(w); });
  camp.add(bc); g.add(camp);
  colliders.push({x:CAMP.x-3.4,z:CAMP.z-1,r:1.7},{x:CAMP.x+3,z:CAMP.z-1.8,r:.9});

  // ---- old mine mouth: rock face, timber portal, dark throat, rails, spoil
  const mine=new T.Group(); const mh=terrainH(MINE.x,MINE.z+4);
  mine.position.set(MINE.x,mh,MINE.z);
  for(let i=0;i<11;i++){ const r=new T.Mesh(new T.IcosahedronGeometry(2.2+R()*2.4,0),
      mat({map:TEX.stone,flatShading:true,color:0x8a857c}));
    r.position.set((i-5)*2.6+(R()-.5)*2, 1.5+R()*3.2, -2.5-Math.abs(i-5)*.4-R()*2);
    r.scale.y=1.35; r.rotation.set(R()*3,R()*3,0); mine.add(r); }
  const throat=new T.Mesh(new T.PlaneGeometry(3.1,3.4), new T.MeshBasicMaterial({color:0x060607}));
  throat.position.set(0,1.7,-.6); mine.add(throat);
  const timber=mat({map:TEX.wood});
  [[-1.8,0],[1.8,0]].forEach(([x])=>{ const p=new T.Mesh(new T.BoxGeometry(.42,3.8,.42),timber);
    p.position.set(x,1.9,-.2); mine.add(p); });
  const lintel=new T.Mesh(new T.BoxGeometry(4.6,.48,.5),timber); lintel.position.set(0,3.85,-.2); mine.add(lintel);
  for(let i=0;i<7;i++){ const s=new T.Mesh(new T.BoxGeometry(1.7,.1,.34),timber);
    s.position.set(0,.07,1+i*1.15); mine.add(s); }
  [[-.62],[.62]].forEach(([x])=>{ const r=new T.Mesh(new T.BoxGeometry(.09,.09,8.4),
    mat({color:0x4c4a48})); r.position.set(x,.16,4); mine.add(r); });
  const spoil=new T.Mesh(new T.ConeGeometry(3,1.7,8),mat({map:TEX.dark,flatShading:true}));
  spoil.position.set(-6.5,.8,3.5); mine.add(spoil);
  const sign=new T.Mesh(new T.BoxGeometry(1.3,.8,.08),mat({map:TEX.planks}));
  sign.position.set(3.4,1.6,1.5); sign.rotation.y=-.4; sign.rotation.z=.08; mine.add(sign);
  g.add(mine);
  colliders.push({x:MINE.x-4.5,z:MINE.z-1,r:2.6},{x:MINE.x+4.5,z:MINE.z-1,r:2.6});

  // ---- standing stones
  const stones=new T.Group(); stones.position.set(STONES.x,terrainH(STONES.x,STONES.z),STONES.z);
  for(let i=0;i<7;i++){ const a=i/7*6.28, hgt=2.6+R()*1.8;
    const s=new T.Mesh(new T.BoxGeometry(1,hgt,.55),mat({map:TEX.stone,flatShading:true,color:0x8d8a80}));
    s.position.set(Math.cos(a)*5.2,hgt/2-.2,Math.sin(a)*5.2);
    s.rotation.set((R()-.5)*.14,-a+Math.PI/2,(R()-.5)*.14); stones.add(s);
    colliders.push({x:STONES.x+Math.cos(a)*5.2,z:STONES.z+Math.sin(a)*5.2,r:.7}); }
  const heart=new T.Mesh(new T.IcosahedronGeometry(.55,0),
    new T.MeshLambertMaterial({color:0x7fd8c8,emissive:0x1d6a5e,flatShading:true}));
  heart.position.y=1.1; stones.add(heart);
  const plinth=new T.Mesh(new T.CylinderGeometry(1,1.3,.7,8),mat({map:TEX.blocks,flatShading:true}));
  plinth.position.y=.3; stones.add(plinth); g.add(stones);

  // ---- broken tower
  const tower=new T.Group(); tower.position.set(TOWER.x,terrainH(TOWER.x,TOWER.z),TOWER.z);
  const shaft=new T.Mesh(new T.CylinderGeometry(2.6,3.3,11,9,1,true),
    new T.MeshLambertMaterial({map:TEX.blocks,flatShading:true,side:T.DoubleSide}));
  shaft.position.y=5.5; tower.add(shaft);
  for(let i=0;i<8;i++){ if(i===2||i===3) continue; const a=i/8*6.28;
    const m=new T.Mesh(new T.BoxGeometry(1,1.3,.5),mat({map:TEX.blocks}));
    m.position.set(Math.cos(a)*2.6,11.5,Math.sin(a)*2.6); m.rotation.y=-a; tower.add(m); }
  const doorHole=new T.Mesh(new T.PlaneGeometry(1.3,2.4),new T.MeshBasicMaterial({color:0x0a0a0c}));
  doorHole.position.set(-3.05,1.2,0); doorHole.rotation.y=-Math.PI/2; tower.add(doorHole);
  for(let i=0;i<6;i++){ const r=new T.Mesh(new T.IcosahedronGeometry(.5+R()*.8,0),mat({map:TEX.blocks,flatShading:true}));
    r.position.set((R()-.5)*9,.3,(R()-.5)*9); tower.add(r); }
  g.add(tower); colliders.push({x:TOWER.x,z:TOWER.z,r:3.2});

  // ---- the bigger world: mountain ring, sky islands, clouds
  const far=new T.Group();
  const mtnM=mat({color:0x5d6470,flatShading:true}), snowM=mat({color:0xc4c8c2,flatShading:true});
  for(let i=0;i<34;i++){ const a=i/34*6.28+R()*.12, d=138+R()*55, h=34+R()*38;
    const m=new T.Mesh(new T.ConeGeometry(24+R()*20,h,6),mtnM);
    m.position.set(Math.cos(a)*d,h/2-4,Math.sin(a)*d); m.rotation.y=R()*3; far.add(m);
    const s=new T.Mesh(new T.ConeGeometry(8+R()*5,h*.32,6),snowM);
    s.position.set(m.position.x,h-4-h*.16,m.position.z); s.rotation.y=m.rotation.y; far.add(s); }
  const skyIslands=[];
  [[-30,44,-150,16],[18,54,-175,22],[62,40,-140,12],[-78,50,-128,11],[96,58,-90,9]].forEach(([x,y,z,s])=>{
    const isl=new T.Group(); isl.position.set(x,y,z);
    const top=new T.Mesh(new T.CylinderGeometry(s,s*.82,2.4,8),mat({color:0x4e5e3c,flatShading:true}));
    isl.add(top);
    const under=new T.Mesh(new T.ConeGeometry(s*.82,s*1.15,8),mat({map:TEX.stone,color:0x7d766b,flatShading:true}));
    under.rotation.x=Math.PI; under.position.y=-s*.58; isl.add(under);
    for(let i=0;i<7;i++){ const t=new T.Mesh(new T.ConeGeometry(1.3,4.6,6),pineM);
      t.position.set((R()-.5)*s*1.3,3.2,(R()-.5)*s*1.3); isl.add(t); }
    const crys=new T.Mesh(new T.IcosahedronGeometry(1.1,0),
      new T.MeshLambertMaterial({color:0x7fd8c8,emissive:0x1d6a5e,flatShading:true}));
    crys.position.y=3.4; isl.add(crys);
    far.add(isl); skyIslands.push(isl); });
  const cloudM=new T.MeshLambertMaterial({color:0xd8d5cc,flatShading:true,transparent:true,opacity:.82});
  const clouds=[];
  for(let i=0;i<22;i++){ const c=new T.Group();
    for(let j=0;j<4;j++){ const b=new T.Mesh(new T.IcosahedronGeometry(3+R()*4,0),cloudM);
      b.scale.y=.38; b.position.set(j*4-6,(R()-.5)*1.4,(R()-.5)*4); c.add(b); }
    c.position.set((R()-.5)*300,46+R()*26,(R()-.5)*300); far.add(c); clouds.push(c); }
  g.add(far);

  return { group:g, trees, nodes, colliders, treeMatrix, heart, skyIslands, clouds, river };
}
