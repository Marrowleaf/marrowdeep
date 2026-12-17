// Things the player builds, and the diggable cave. Piece meshes are built
// from data.js types; collision shapes are declared alongside so a wall is
// solid, a door is a real gap with a real door, and a roof lifts away when
// you step inside (cutaway).
import { rng, mat, blobShadow } from './util.js';
import { TEX } from './world.js';
const T = window.THREE;

export function pieceMesh(type) {
  const g = new T.Group();
  const wood = mat({ map:TEX.wood }), planks = mat({ map:TEX.planks }),
        stone = mat({ map:TEX.stone, flatShading:true }), blocks = mat({ map:TEX.blocks });
  const box = (w,h,d,m,x=0,y=0,z=0,ry=0) => { const b=new T.Mesh(new T.BoxGeometry(w,h,d),m);
    b.position.set(x,y,z); b.rotation.y=ry; g.add(b); return b; };

  if (type==='campfire') {
    for(let i=0;i<8;i++){ const a=i/8*6.28;
      const s=new T.Mesh(new T.IcosahedronGeometry(.26,0),stone);
      s.position.set(Math.cos(a)*.85,.16,Math.sin(a)*.85); g.add(s); }
    for(let i=0;i<5;i++){ const l=new T.Mesh(new T.CylinderGeometry(.07,.09,1.1,5),wood);
      l.rotation.set(Math.PI/2.3, i/5*6.28, 0); l.position.y=.22; g.add(l); }
    const fire=new T.Group();
    [[.5,1.1,0xd86a24],[.34,.85,0xe89a34],[.18,.6,0xf4c95c]].forEach(([r,h,c])=>{
      const f=new T.Mesh(new T.ConeGeometry(r,h,6),
        new T.MeshBasicMaterial({color:c,transparent:true,opacity:.9}));
      f.position.y=.25+h/2; fire.add(f); });
    g.add(fire); g.userData.fire=fire;
    box(.08,1.5,.08,wood,-.8,.75,0); box(.08,1.5,.08,wood,.8,.75,0); box(1.7,.07,.07,wood,0,1.5,0);
  }
  else if (type==='forge') {
    box(2.2,1.1,1.6,blocks,0,.55,0);
    box(.8,2.6,.8,blocks,-.6,1.3,-.3);
    const mouth=new T.Mesh(new T.PlaneGeometry(1,.7),new T.MeshBasicMaterial({color:0x1a0d05}));
    mouth.position.set(.25,.5,.82); g.add(mouth);
    const glow=new T.Mesh(new T.PlaneGeometry(.85,.5),new T.MeshBasicMaterial({color:0xe07020}));
    glow.position.set(.25,.42,.84); g.add(glow); g.userData.fire=glow;
    box(1.1,.18,.5,mat({color:0x3c3c40}),1.7,.85,.5);          // anvil
    box(.4,.75,.4,wood,1.7,.38,.5);
    const roof=new T.Mesh(new T.ConeGeometry(2.3,1,4),mat({map:TEX.roof,flatShading:true}));
    roof.position.set(.3,3.1,0); roof.rotation.y=Math.PI/4; g.add(roof);
    [[-1.4,1],[2,1]].forEach(([x,z])=>box(.14,2.7,.14,wood,x,1.35,z));
    g.add(blobShadow(1.8,.3));
  }
  else if (type==='chest') {
    box(1.2,.65,.7,planks,0,.33,0);
    const lid=box(1.26,.22,.76,wood,0,.76,0); lid.rotation.x=-.06;
    box(.14,.2,.06,mat({color:0x8a7a3a}),0,.62,.38);
    g.add(blobShadow(.9,.3));
  }
  else if (type==='sawmill') {
    box(3,.25,2,planks,0,.75,0);
    [[-1.3,-.8],[1.3,-.8],[-1.3,.8],[1.3,.8]].forEach(([x,z])=>box(.18,.8,.18,wood,x,.4,z));
    const wheel=new T.Group(); wheel.position.set(-1.9,1.5,0);
    const rim=new T.Mesh(new T.TorusGeometry(1.5,.13,6,14),wood); wheel.add(rim);
    for(let i=0;i<8;i++){ const a=i/8*6.28;
      const sp=new T.Mesh(new T.BoxGeometry(.1,3,.1),wood); sp.rotation.z=a; wheel.add(sp);
      const pad=new T.Mesh(new T.BoxGeometry(.55,.3,.5),planks);
      pad.position.set(Math.cos(a)*1.5,Math.sin(a)*1.5,0); pad.rotation.z=a; wheel.add(pad); }
    wheel.rotation.y=Math.PI/2; g.add(wheel); g.userData.wheel=wheel;
    const blade=new T.Mesh(new T.CylinderGeometry(.62,.62,.05,14),mat({color:0x9aa0a4}));
    blade.rotation.x=Math.PI/2; blade.position.set(.2,1.15,0); g.add(blade); g.userData.blade=blade;
    const log=new T.Mesh(new T.CylinderGeometry(.24,.24,2.4,7),wood);
    log.rotation.z=Math.PI/2; log.position.set(.2,1.02,.55); g.add(log);
    box(.16,2.4,.16,wood,-1.9,1.2,-.7); box(.16,2.4,.16,wood,-1.9,1.2,.7);
    g.add(blobShadow(2,.28));
  }
  else if (type==='foundation') {
    box(4,.32,4,planks,0,.16,0);
    [[-1.8,-1.8],[1.8,-1.8],[-1.8,1.8],[1.8,1.8]].forEach(([x,z])=>box(.34,.5,.34,stone,x,.1,z));
  }
  else if (type==='wall') {
    box(4,2.8,.24,planks,0,1.72,0);
    box(4.1,.22,.34,wood,0,3.2,0); box(4.1,.2,.34,wood,0,.42,0);
    [-1.9,0,1.9].forEach(x=>box(.2,2.9,.32,wood,x,1.75,0));
    const win=new T.Mesh(new T.PlaneGeometry(.8,.8),
      new T.MeshLambertMaterial({color:0x2c3844,emissive:0x33270e,side:T.DoubleSide}));
    win.position.set(1,2,.14); g.add(win);
  }
  else if (type==='doorWall') {
    box(1.4,2.8,.24,planks,-1.3,1.72,0); box(1.4,2.8,.24,planks,1.3,1.72,0);
    box(1.2,.7,.24,planks,0,2.85,0);
    box(4.1,.22,.34,wood,0,3.2,0);
    [-1.9,-.62,.62,1.9].forEach(x=>box(.2,2.9,.32,wood,x,1.75,0));
    const hinge=new T.Group(); hinge.position.set(-.55,0,0);
    const door=new T.Mesh(new T.BoxGeometry(1.1,2.25,.09),mat({map:TEX.wood}));
    door.position.set(.55,1.45,0); hinge.add(door);
    const knob=new T.Mesh(new T.IcosahedronGeometry(.08,0),mat({color:0x2e2e30}));
    knob.position.set(1,1.45,.12); hinge.add(knob);
    g.add(hinge); g.userData.door=hinge;
  }
  else if (type==='roof') {
    const r=new T.Mesh(new T.ConeGeometry(3.35,1.9,4),mat({map:TEX.roof,flatShading:true}));
    r.position.y=4.2; r.rotation.y=Math.PI/4; g.add(r);
    box(4.3,.18,4.3,wood,0,3.28,0);
  }
  else if (type==='lantern') {
    box(.14,2.6,.14,wood,0,1.3,0); box(.8,.1,.1,wood,.3,2.55,0);
    const lamp=new T.Mesh(new T.BoxGeometry(.3,.38,.3),
      new T.MeshBasicMaterial({color:0xf0b95c}));
    lamp.position.set(.62,2.25,0); g.add(lamp); g.userData.fire=lamp;
  }
  else if (type==='liftFrame') {
    // Placeholder gameplay piece only: four posts, ring beams, crystal cradle.
    [[-1.7,-1.7],[1.7,-1.7],[-1.7,1.7],[1.7,1.7]].forEach(([x,z])=>box(.22,4.6,.22,wood,x,2.3,z));
    box(3.8,.2,.22,wood,0,4.55,-1.7); box(3.8,.2,.22,wood,0,4.55,1.7);
    box(.22,.2,3.8,wood,-1.7,4.55,0); box(.22,.2,3.8,wood,1.7,4.55,0);
    box(3.2,.18,3.2,planks,0,.18,0);
    const cradle=new T.Mesh(new T.TorusGeometry(.75,.07,6,14),mat({color:0x3c3c40,flatShading:true}));
    cradle.rotation.x=Math.PI/2; cradle.position.y=3.5; g.add(cradle);
    const crys=new T.Mesh(new T.IcosahedronGeometry(.5,0),
      new T.MeshLambertMaterial({color:0x7fd8c8,emissive:0x1d6a5e,flatShading:true}));
    crys.position.y=3.5; g.add(crys); g.userData.crystal=crys;
    g.add(blobShadow(2.1,.3));
  }
  return g;
}

// Collision in local space: circles {x,z,r} or boxes {x,z,hw,hd} (rotated by piece rot)
export const PIECE_COLLISION = {
  campfire:[{x:0,z:0,r:.8}], forge:[{x:0,z:0,hw:1.2,hd:.9}], chest:[{x:0,z:0,r:.7}],
  sawmill:[{x:0,z:0,hw:1.7,hd:1.1}], foundation:[], lantern:[{x:0,z:0,r:.25}],
  wall:[{x:0,z:0,hw:2,hd:.18}],
  doorWall:[{x:-1.3,z:0,hw:.72,hd:.18},{x:1.3,z:0,hw:.72,hd:.18}],
  roof:[],
  liftFrame:[{x:-1.7,z:-1.7,r:.28},{x:1.7,z:-1.7,r:.28},{x:-1.7,z:1.7,r:.28},{x:1.7,z:1.7,r:.28}],
};

// ---------------- the old mine: a diggable grid ----------------
export const CAVE = { W:27, D:27, CELL:2, entry:{x:13,z:26} };
export const cellKey = (x,z)=>x+','+z;
export function caveStart() {
  const dug=[];
  for(let z=26;z>=20;z--) dug.push(cellKey(13,z));
  for(let x=11;x<=15;x++) for(let z=18;z<=20;z++) dug.push(cellKey(x,z));
  dug.push(cellKey(10,19), cellKey(16,19), cellKey(13,17));
  return [...new Set(dug)];
}
export function caveVeins() {
  const R=rng(4242), v={};
  for(let x=0;x<CAVE.W;x++) for(let z=0;z<CAVE.D;z++) {
    const depth=(CAVE.D-z)/CAVE.D, r=R();
    if (z<5 && r<.10) v[cellKey(x,z)]='skyCrystal';
    else if (r<.05+depth*.05) v[cellKey(x,z)]='ironOre';
    else if (r<.15+depth*.05) v[cellKey(x,z)]='copperOre';
    else if (r<.27) v[cellKey(x,z)]='coal';
  }
  // guaranteed early finds near the old workings, and a humming heart deep in
  v[cellKey(13,16)]='copperOre'; v[cellKey(12,17)]='coal'; v[cellKey(14,17)]='copperOre';
  v[cellKey(13,3)]='skyCrystal'; v[cellKey(12,3)]='skyCrystal'; v[cellKey(13,8)]='ironOre';
  return v;
}
export const caveToWorld = (cx,cz)=>({ x:(cx-CAVE.W/2+.5)*CAVE.CELL, z:(cz-CAVE.D/2+.5)*CAVE.CELL });
export const worldToCave = (x,z)=>({ x:Math.floor(x/CAVE.CELL+CAVE.W/2), z:Math.floor(z/CAVE.CELL+CAVE.D/2) });

export function buildCave(veins) {
  const g=new T.Group();
  const floorTex=TEX.dark.clone(); floorTex.repeat.set(16,16); floorTex.needsUpdate=true;
  const floor=new T.Mesh(new T.PlaneGeometry(CAVE.W*CAVE.CELL+8,CAVE.D*CAVE.CELL+8),
    mat({map:floorTex})); floor.rotation.x=-Math.PI/2; g.add(floor);
  const count=CAVE.W*CAVE.D;
  const blocks=new T.InstancedMesh(new T.BoxGeometry(CAVE.CELL,3.4,CAVE.CELL),
    new T.MeshLambertMaterial({map:TEX.stone}), count);
  const tint={ coal:new T.Color(0x4a4a52), copperOre:new T.Color(0x5e8a7c),
               ironOre:new T.Color(0x9a6a4c), skyCrystal:new T.Color(0x6fd0c0) };
  const plain=new T.Color(0x8a8378), R=rng(31);
  let i=0; const index={};
  for(let x=0;x<CAVE.W;x++) for(let z=0;z<CAVE.D;z++) {
    index[cellKey(x,z)]=i;
    const v=veins[cellKey(x,z)];
    blocks.setColorAt(i, v? tint[v] : plain.clone().multiplyScalar(.82+R()*.3));
    i++;
  }
  g.add(blocks);
  // old timbering and rails in the entrance drift
  const wood=mat({map:TEX.wood});
  const supports=new T.Group(); g.add(supports);
  function supportAt(cx,cz,rot=0){
    const {x,z}=caveToWorld(cx,cz), s=new T.Group();
    s.position.set(x,0,z); s.rotation.y=rot;
    [-.85,.85].forEach(px=>{ const p=new T.Mesh(new T.BoxGeometry(.2,3,.2),wood);
      p.position.set(px,1.5,0); s.add(p); });
    const top=new T.Mesh(new T.BoxGeometry(2,.22,.24),wood); top.position.y=3; s.add(top);
    supports.add(s); return s;
  }
  for(let z=25;z>=19;z-=2) supportAt(13,z);
  const entry=caveToWorld(CAVE.entry.x,CAVE.entry.z);
  const glow=new T.Mesh(new T.PlaneGeometry(2.4,3.2),new T.MeshBasicMaterial({color:0xbcc4b2}));
  glow.position.set(entry.x,1.6,entry.z+1.6); glow.rotation.y=Math.PI; g.add(glow);
  // dropped picks and a rusted tub where they left in a hurry
  const tub=new T.Mesh(new T.BoxGeometry(1.1,.7,1.6),mat({color:0x4e4238,flatShading:true}));
  const tw=caveToWorld(14,20); tub.position.set(tw.x,.45,tw.z); tub.rotation.y=.4; g.add(tub);
  const M=new T.Matrix4();
  function refresh(dugSet, playerZ=999){
    const nearDug=(x,z)=>[[1,0],[-1,0],[0,1],[0,-1]].some(([a,b])=>dugSet.has(cellKey(x+a,z+b)));
    for(let x=0;x<CAVE.W;x++) for(let z=0;z<CAVE.D;z++) {
      const i=index[cellKey(x,z)], w=caveToWorld(x,z);
      if (dugSet.has(cellKey(x,z)) || !nearDug(x,z))
        M.makeScale(.0001,.0001,.0001).setPosition(w.x,-10,w.z);   // solid earth is darkness
      else if (w.z > playerZ+1.4)
        M.makeScale(1,.26,1).setPosition(w.x,.44,w.z);             // camera-side cutaway
      else M.identity().setPosition(w.x,1.7,w.z);
      blocks.setMatrixAt(i,M);
    }
    blocks.instanceMatrix.needsUpdate=true;
    if (blocks.instanceColor) blocks.instanceColor.needsUpdate=true;
  }
  return { group:g, blocks, refresh, supportAt, supports };
}
