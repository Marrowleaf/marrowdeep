// Marrowdeep — pilot valley. Engine, player, controls, systems, UI.
// Regions (world.js), structures/cave (structures.js) and all production
// data (data.js) are separate so the continent, factory era and planets
// bolt on without a rewrite.
import { ITEMS, RECIPES, MACHINES, PIECES, SKILLS, OBJECTIVES, JOURNAL } from './data.js';
import { clamp, lerp, smooth, dist2, mat, blobShadow, fmtCost } from './util.js';
import { buildValley, terrainH, riverDist, CAMP, MINE, STONES, TOWER, TEX } from './world.js';
import { pieceMesh, PIECE_COLLISION, CAVE, cellKey, caveStart, caveVeins,
         caveToWorld, worldToCave, buildCave } from './structures.js';
const T = window.THREE;
const $ = id => document.getElementById(id);
const SAVE_KEY = 'marrowdeep-save-v1';

// ---------------- state ----------------
function freshState() {
  return { v:1, mode:'valley', pos:{x:CAMP.x, z:CAMP.z+5}, valleyPos:null, heading:0,
    time:9.2, inv:{wood:0,stone:0}, storage:{}, stats:{}, flags:{}, journal:['start'],
    skills:{mining:0,woodcutting:0,building:0,smithing:0}, tools:{pick:1,axe:1},
    felled:[], nodeHp:{}, built:[], dug:caveStart(), caveHp:{}, objective:0,
    cart:{exists:false,x:0,z:0,hitched:false}, nextId:1 };
}
let S = freshState();
try { const raw = localStorage.getItem(SAVE_KEY); if (raw) S = Object.assign(freshState(), JSON.parse(raw)); } catch(e) {}
const serialize = () => JSON.stringify(S, (k,v) => k==='_mesh' ? undefined : v);
const save = () => { try { localStorage.setItem(SAVE_KEY, serialize()); } catch(e) {} };
setInterval(save, 8000);

const count = k => S.inv[k] || 0;
const weight = () => Object.entries(S.inv).reduce((a,[k,v]) => a + (ITEMS[k]?.kg||0)*v, 0);
const capacity = () => 45 + (S.cart.exists && S.cart.hitched ? 70 : 0);
const canAfford = c => Object.entries(c).every(([k,v]) => count(k) >= v);
function pay(c){ for (const [k,v] of Object.entries(c)) S.inv[k] = count(k)-v; }
function gain(k, n=1, quiet=false){
  S.inv[k] = count(k)+n; S.stats[k] = (S.stats[k]||0)+n;
  if (!quiet) toast(`+${n} ${ITEMS[k].name}`);
}
const skillLvl = k => Math.floor(Math.sqrt((S.skills[k]||0)/24)) + 1;
function xp(k, n){
  const before = skillLvl(k); S.skills[k] = (S.skills[k]||0)+n;
  if (skillLvl(k) > before) toast(`${SKILLS[k]} level ${skillLvl(k)}`);
}
let toastTimer = 0;
function toast(msg){ const t=$('toast'); t.textContent=msg; t.style.opacity=1;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.style.opacity=0, 1900); }
function unlockJournal(id){
  if (S.journal.includes(id)) return; S.journal.push(id);
  toast('Journal: ' + JOURNAL.find(j=>j.id===id).title);
}

// ---------------- renderer / scene ----------------
const canvas = $('game');
const renderer = new T.WebGLRenderer({ canvas, antialias:false });
const scene = new T.Scene();
scene.background = new T.Color(0x98a49c);
scene.fog = new T.Fog(0x98a49c, 55, 210);
const camera = new T.PerspectiveCamera(58, 1, .1, 600);
const hemi = new T.HemisphereLight(0xbcc6ba, 0x3e3c2e, .55); scene.add(hemi);
const sun = new T.DirectionalLight(0xffe0ae, .8); scene.add(sun); scene.add(sun.target);
const lantern = new T.PointLight(0xffb45c, 0, 24, 1.2); scene.add(lantern);
function resize(){
  // low internal resolution, nearest upscale: the PS2 crunch is free performance
  const scale = Math.min(window.devicePixelRatio||1, 2) * .62;
  renderer.setPixelRatio(scale);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const valley = buildValley(); scene.add(valley.group);
const veins = caveVeins();
const cave = buildCave(veins); cave.group.visible = false; scene.add(cave.group);
let dugSet = new Set(S.dug);
cave.refresh(dugSet);

// restore felled trees / mined nodes
for (const id of S.felled) { const t=valley.trees[id]; if (t){ t.hp=0; valley.treeMatrix(t,false); } }
for (const [id,hp] of Object.entries(S.nodeHp)) { const n=valley.nodes[id]; if (!n) continue;
  n.hp=hp; if (hp<=0) n.grp.visible=false; else n.grp.scale.setScalar(.55+.45*hp/n.maxHp); }

// ---------------- player ----------------
function buildPlayer(){
  const g = new T.Group();
  const tunic=mat({color:0x5a4a30,flatShading:true}), cloth=mat({color:0x3e4a4c,flatShading:true}),
        skin=mat({color:0xc09a76,flatShading:true}), leather=mat({map:TEX.wood});
  const box=(w,h,d,m,x,y,z)=>{const b=new T.Mesh(new T.BoxGeometry(w,h,d),m);b.position.set(x,y,z);return b;};
  const hips=new T.Group(); hips.position.y=.92; g.add(hips);
  hips.add(box(.52,.62,.3,tunic,0,.32,0));
  hips.add(box(.56,.14,.34,leather,0,.06,0));                       // belt
  const pack=box(.46,.56,.24,mat({color:0x6e5a38,flatShading:true}),0,.36,.28); hips.add(pack);
  const roll=new T.Mesh(new T.CylinderGeometry(.13,.13,.52,7),mat({color:0x6e3f34}));
  roll.rotation.z=Math.PI/2; roll.position.set(0,.72,.28); hips.add(roll);
  const head=new T.Group(); head.position.y=.78; hips.add(head);
  head.add(box(.34,.38,.32,skin,0,.16,0));
  head.add(box(.36,.16,.1,mat({color:0x3a2a1a}),0,.02,-.14));       // beard
  const brim=new T.Mesh(new T.CylinderGeometry(.42,.44,.05,9),mat({color:0x4a3a22,flatShading:true}));
  brim.position.y=.38; head.add(brim);
  const crown=new T.Mesh(new T.CylinderGeometry(.2,.24,.24,8),brim.material);
  crown.position.y=.5; head.add(crown);
  const mkArm=s=>{ const a=new T.Group(); a.position.set(.34*s,.58,0);
    a.add(box(.15,.58,.17,cloth,0,-.26,0)); a.add(box(.13,.14,.14,skin,0,-.6,0)); hips.add(a); return a; };
  const mkLeg=s=>{ const l=new T.Group(); l.position.set(.15*s,.92,0);
    l.add(box(.18,.8,.2,mat({color:0x40382c,flatShading:true}),0,-.4,0));
    l.add(box(.17,.14,.3,leather,0,-.85,-.04)); g.add(l); return l; };
  const armL=mkArm(-1), armR=mkArm(1), legL=mkLeg(-1), legR=mkLeg(1);
  // tools in the right hand
  const pick=new T.Group(), axe=new T.Group();
  const haft=new T.Mesh(new T.CylinderGeometry(.03,.035,.95,5),leather); pick.add(haft);
  const pHead=new T.Mesh(new T.TorusGeometry(.34,.045,5,9,Math.PI),mat({color:0x55565c,flatShading:true}));
  pHead.position.y=.48; pHead.rotation.z=0; pick.add(pHead);
  const haft2=haft.clone(); axe.add(haft2);
  const blade=box(.06,.3,.36,mat({color:0x6a6c72,flatShading:true}),0,.42,-.14); axe.add(blade);
  [pick,axe].forEach(t=>{ t.position.set(0,-.62,-.06); t.rotation.x=Math.PI/2.4; armR.add(t); });
  axe.visible=false;
  g.add(blobShadow(.55,.42));
  return { g, hips, head, armL, armR, legL, legR, pick, axe };
}
const P = buildPlayer(); scene.add(P.g);

const cartMesh = (()=>{ const g=new T.Group(); const wood=mat({map:TEX.wood});
  const tray=new T.Mesh(new T.BoxGeometry(1.25,.5,1.9),mat({map:TEX.planks})); tray.position.y=.72; g.add(tray);
  [[-.72,0],[.72,0]].forEach(([x])=>{ const w=new T.Mesh(new T.CylinderGeometry(.52,.52,.09,10),wood);
    w.rotation.z=Math.PI/2; w.position.set(x,.52,.2); g.add(w); });
  [[-.45],[.45]].forEach(([x])=>{ const s=new T.Mesh(new T.BoxGeometry(.07,.07,1.6),wood);
    s.position.set(x,.66,-1.6); s.rotation.x=.12; g.add(s); });
  const load=new T.Mesh(new T.IcosahedronGeometry(.55,0),mat({map:TEX.stone,flatShading:true}));
  load.position.y=1.0; load.scale.set(.72,.5,1.05); g.add(load);
  g.add(blobShadow(1.1,.32)); g.visible=false; scene.add(g); return g; })();

// ---------------- built pieces ----------------
const builtGroup = new T.Group(); scene.add(builtGroup);
const fireLights = [];
function addBuiltMesh(b){
  const m = pieceMesh(b.type);
  m.position.set(b.x, terrainH(b.x,b.z), b.z); m.rotation.y = b.rot||0;
  b._mesh = m; builtGroup.add(m);
  if ((b.type==='campfire'||b.type==='forge'||b.type==='lantern') && fireLights.length < 6) {
    const l=new T.PointLight(0xff9a44, .0, 11, 1.8);
    l.position.set(b.x, terrainH(b.x,b.z)+1.4, b.z); scene.add(l); fireLights.push(l);
  }
  return m;
}
S.built.forEach(addBuiltMesh);

// ---------------- sound: tiny synth thunks, no assets ----------------
let AC=null;
function thunk(f=90, d=.09, type='triangle', v=.16){
  try{ AC = AC || new (window.AudioContext||window.webkitAudioContext)();
    const o=AC.createOscillator(), g=AC.createGain();
    o.type=type; o.frequency.setValueAtTime(f,AC.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(35,f*.55),AC.currentTime+d);
    g.gain.setValueAtTime(v,AC.currentTime); g.gain.exponentialRampToValueAtTime(.001,AC.currentTime+d);
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime+d+.02);
  }catch(e){}
}

// hit chips
const chips=[];
function burst(x,y,z,color=0x9a8a6a){
  for(let i=0;i<9;i++){ const m=new T.Mesh(new T.BoxGeometry(.09,.09,.09),
      new T.MeshBasicMaterial({color}));
    m.position.set(x,y,z); scene.add(m);
    chips.push({m,vx:(Math.random()-.5)*3.4,vy:2+Math.random()*2.4,vz:(Math.random()-.5)*3.4,life:.55}); }
}

// ---------------- input ----------------
let camYaw=.35, camPitch=.42, started=false;
const keys={}; const joyVec={x:0,y:0};
addEventListener('keydown',e=>{ keys[e.key.toLowerCase()]=true;
  if(e.key.toLowerCase()==='e') doAction();
  if(e.key.toLowerCase()==='b') openPanel('build');
  if(e.key==='Escape'){ closePanel(); cancelBuild(); }
  if(e.key.toLowerCase()==='r' && buildMode) rotateGhost();
  if(e.key==='Enter' && buildMode) placeGhost();
});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);

let drag=null;
canvas.addEventListener('pointerdown',e=>{ drag={id:e.pointerId,x:e.clientX,y:e.clientY}; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove',e=>{ if(!drag||e.pointerId!==drag.id) return;
  camYaw -= (e.clientX-drag.x)*.006; camPitch = clamp(camPitch + (e.clientY-drag.y)*.004, .08, 1.15);
  drag.x=e.clientX; drag.y=e.clientY; });
canvas.addEventListener('pointerup',()=>drag=null);
canvas.addEventListener('pointercancel',()=>drag=null);

const joy=$('joy'), knob=$('joyKnob'); let joyId=null;
function joyMove(e){ const r=joy.getBoundingClientRect();
  let dx=(e.clientX-(r.left+r.width/2))/(r.width/2), dy=(e.clientY-(r.top+r.height/2))/(r.height/2);
  const m=Math.hypot(dx,dy); if(m>1){dx/=m;dy/=m;}
  joyVec.x=dx; joyVec.y=dy;
  knob.style.transform=`translate(calc(-50% + ${dx*36}px), calc(-50% + ${dy*36}px))`; }
joy.addEventListener('pointerdown',e=>{ joyId=e.pointerId; joy.setPointerCapture(e.pointerId); joyMove(e); e.stopPropagation(); });
joy.addEventListener('pointermove',e=>{ if(e.pointerId===joyId) joyMove(e); });
const joyEnd=()=>{ joyId=null; joyVec.x=joyVec.y=0; knob.style.transform='translate(-50%,-50%)'; };
joy.addEventListener('pointerup',joyEnd); joy.addEventListener('pointercancel',joyEnd);

// ---------------- movement & collision ----------------
let walkPhase=0, swingT=0, swingCd=0, moving=false;
function playerY(){
  if (S.mode==='cave') return 0;
  let y=terrainH(S.pos.x,S.pos.z);
  for (const b of S.built) if (b.type==='foundation' &&
      Math.abs(S.pos.x-b.x)<2 && Math.abs(S.pos.z-b.z)<2)
    y=Math.max(y, terrainH(b.x,b.z)+.32);
  return y;
}
function collideValley(){
  const p=S.pos;
  for (const c of valley.colliders) {
    if (c.tree!==undefined && valley.trees[c.tree].hp<=0) continue;
    if (c.node!==undefined && valley.nodes[c.node].hp<=0) continue;
    const dx=p.x-c.x, dz=p.z-c.z, d=Math.hypot(dx,dz), min=c.r+.38;
    if (d<min && d>.001){ p.x=c.x+dx/d*min; p.z=c.z+dz/d*min; }
  }
  for (const b of S.built) for (const c of (PIECE_COLLISION[b.type]||[])) {
    const rot=b.rot||0, cos=Math.cos(-rot), sin=Math.sin(-rot);
    let dx=p.x-b.x, dz=p.z-b.z;
    let lx=dx*cos-dz*sin, lz=dx*sin+dz*cos;
    if (c.r){ const d=Math.hypot(lx-c.x,lz-c.z), min=c.r+.38;
      if(d<min&&d>.001){ lx=c.x+(lx-c.x)/d*min; lz=c.z+(lz-c.z)/d*min; } else continue; }
    else { const ox=(c.hw+.36)-Math.abs(lx-c.x), oz=(c.hd+.36)-Math.abs(lz-c.z);
      if(ox<=0||oz<=0) continue;
      if(ox<oz) lx=c.x+Math.sign(lx-c.x||1)*(c.hw+.36); else lz=c.z+Math.sign(lz-c.z||1)*(c.hd+.36); }
    const c2=Math.cos(rot), s2=Math.sin(rot);
    p.x=b.x+lx*c2-lz*s2; p.z=b.z+lx*s2+lz*c2;
  }
  p.x=clamp(p.x,-76,76); p.z=clamp(p.z,-76,76);
}
function collideCave(){
  const p=S.pos, c=worldToCave(p.x,p.z);
  for(let x=c.x-1;x<=c.x+1;x++) for(let z=c.z-1;z<=c.z+1;z++){
    if (dugSet.has(cellKey(x,z))) continue;
    const w=caveToWorld(x,z), hw=CAVE.CELL/2+.34;
    const ox=hw-Math.abs(p.x-w.x), oz=hw-Math.abs(p.z-w.z);
    if(ox>0&&oz>0){ if(ox<oz) p.x=w.x+Math.sign(p.x-w.x||1)*hw; else p.z=w.z+Math.sign(p.z-w.z||1)*hw; }
  }
}
function move(dt){
  let ix=joyVec.x, iz=joyVec.y;
  if(keys['w']||keys['arrowup']) iz-=1; if(keys['s']||keys['arrowdown']) iz+=1;
  if(keys['a']||keys['arrowleft']) ix-=1; if(keys['d']||keys['arrowright']) ix+=1;
  const m=Math.hypot(ix,iz); moving=m>.12;
  if(!moving) return;
  if(m>1){ix/=m;iz/=m;}
  const f={x:-Math.sin(camYaw), z:-Math.cos(camYaw)}, r={x:-f.z, z:f.x};
  const dx=f.x*(-iz)+r.x*ix, dz=f.z*(-iz)+r.z*ix;
  const heavy = weight()>capacity() ? .45 : weight()>capacity()*.8 ? .75 : 1;
  const wading = S.mode==='valley' && riverDist(S.pos.x,S.pos.z)<2.4 ? .55 : 1;
  const speed=(keys['shift']?8.4:5.4)*heavy*wading;
  const ox=S.pos.x, oz=S.pos.z;
  S.pos.x+=dx*speed*dt; S.pos.z+=dz*speed*dt;
  if (S.mode==='valley'){
    if (terrainH(S.pos.x,S.pos.z) > 9.5 && terrainH(ox,oz) <= 9.5){ S.pos.x=ox; S.pos.z=oz; }
    collideValley();
  } else collideCave();
  const target=Math.atan2(dx,dz)+Math.PI;
  let d=target-S.heading; while(d>Math.PI)d-=6.283; while(d<-Math.PI)d+=6.283;
  S.heading+=d*Math.min(1,dt*11);
  walkPhase+=dt*speed*1.7;
}

// ---------------- targeting & actions ----------------
let target=null;
function findTarget(){
  const p=S.pos; let best=null, bd=1e9;
  const consider=(t,x,z,range)=>{ const d=Math.hypot(p.x-x,p.z-z);
    if(d<range && d<bd){ bd=d; best=t; } };
  if (S.mode==='cave'){
    const e=caveToWorld(CAVE.entry.x,CAVE.entry.z);
    if (Math.hypot(p.x-e.x,p.z-e.z)<2.6) return {kind:'exit',label:'LEAVE'};
    const c=worldToCave(p.x,p.z);
    let bb=null, bs=-1e9;
    const fx=-Math.sin(S.heading), fz=-Math.cos(S.heading);
    for(let x=c.x-2;x<=c.x+2;x++) for(let z=c.z-2;z<=c.z+2;z++){
      if(x<0||z<0||x>=CAVE.W||z>=CAVE.D||dugSet.has(cellKey(x,z))) continue;
      const w=caveToWorld(x,z), d=Math.hypot(p.x-w.x,p.z-w.z);
      if(d>3.4) continue;
      const facing=((w.x-p.x)*fx+(w.z-p.z)*fz)/(d||1);
      const score=facing*2.2-d*.55+(veins[cellKey(x,z)]?.35:0);
      if(score>bs){ bs=score; bb={kind:'dig',cx:x,cz:z,x:w.x,z:w.z,
        label: veins[cellKey(x,z)] ? 'MINE '+ITEMS[veins[cellKey(x,z)]].name.split(' ')[0].toUpperCase() : 'DIG'}; }
    }
    return bb;
  }
  consider({kind:'mine',label:'ENTER MINE'}, MINE.x, MINE.z+2.5, 3.6);
  consider({kind:'stones',label:'LISTEN'}, STONES.x, STONES.z, 4.5);
  for (const t of valley.trees) if(t.hp>0) consider({kind:'tree',t,label:'CHOP'},t.x,t.z,2.7);
  for (const n of valley.nodes) if(n.hp>0)
    consider({kind:'node',n,label:'MINE '+ITEMS[n.kind].name.split(' ')[0].toUpperCase()},n.x,n.z,3);
  for (const b of S.built){
    if (MACHINES[b.type]) consider({kind:'machine',b,label:MACHINES[b.type].name.toUpperCase()},b.x,b.z,3.2);
    if (b.type==='chest') consider({kind:'chest',b,label:'CHEST'},b.x,b.z,2.6);
  }
  if (S.cart.exists) consider({kind:'cart',label:S.cart.hitched?'UNHITCH':'HITCH CART'},S.cart.x,S.cart.z,3);
  return best;
}
function swing(){ if(swingCd>0) return false; swingCd=.42; swingT=1; return true; }
function tooHeavy(){ if(weight()>=capacity()){ toast('Too heavy. Drop something at a chest, or hitch the cart.'); return true; } return false; }

function doAction(){
  if(!started || !$('panel').classList.contains('hidden')) return;
  const t=target; if(!t) return;
  if(t.kind==='tree'){
    if(tooHeavy()||!swing()) return;
    S.heading=Math.atan2(t.t.x-S.pos.x,t.t.z-S.pos.z)+Math.PI;
    thunk(75,.1,'triangle',.2); burst(t.t.x,t.t.h+1.3,t.t.z,0x8a6a40);
    t.t.hp-=[0,1,1.7,2.6][S.tools.axe]+skillLvl('woodcutting')*.06;
    gain('wood',1); xp('woodcutting',3);
    if(t.t.hp<=0){ valley.treeMatrix(t.t,false); S.felled.push(t.t.id);
      gain('wood',3); thunk(52,.35,'triangle',.24); toast('Timber. +3 wood'); }
  }
  else if(t.kind==='node'){
    if(tooHeavy()||!swing()) return;
    S.heading=Math.atan2(t.n.x-S.pos.x,t.n.z-S.pos.z)+Math.PI;
    thunk(180,.07,'square',.07); thunk(70,.1); burst(t.n.x,t.n.h+1,t.n.z,0xb0a48c);
    t.n.hp-=[0,1,1.7,2.6][S.tools.pick]+skillLvl('mining')*.06;
    gain(t.n.kind,1); if(t.n.kind!=='stone'&&Math.random()<.4) gain('stone',1,true);
    xp('mining',4);
    S.nodeHp[t.n.id]=Math.max(0,t.n.hp);
    if(t.n.hp<=0) t.n.grp.visible=false; else t.n.grp.scale.setScalar(.55+.45*t.n.hp/t.n.maxHp);
  }
  else if(t.kind==='dig'){
    if(tooHeavy()||!swing()) return;
    S.heading=Math.atan2(t.x-S.pos.x,t.z-S.pos.z)+Math.PI;
    thunk(160,.07,'square',.07); thunk(64,.12); burst(t.x,1.4,t.z,0x8a8378);
    const k=cellKey(t.cx,t.cz);
    S.caveHp[k]=(S.caveHp[k]??3)-([0,1,1.7,2.6][S.tools.pick]+skillLvl('mining')*.06);
    xp('mining',3);
    if(S.caveHp[k]<=0){
      dugSet.add(k); S.dug=[...dugSet]; cave.refresh(dugSet,S.pos.z); delete S.caveHp[k];
      gain('stone',2);
      const v=veins[k];
      if(v){ gain(v, v==='skyCrystal'?1:2); if(v==='skyCrystal'){ unlockJournal('crystal'); thunk(660,.5,'sine',.14);} }
      if(count('support')>0 && (t.cx+t.cz)%3===0){ S.inv.support--; cave.supportAt(t.cx,t.cz); }
      thunk(48,.3,'triangle',.22);
    }
  }
  else if(t.kind==='mine') enterCave();
  else if(t.kind==='exit') leaveCave();
  else if(t.kind==='stones'){ S.flags.stones=true; unlockJournal('stones');
    thunk(520,.8,'sine',.1); toast('A hum in your teeth. The sky islands are real.'); }
  else if(t.kind==='machine') openMachine(t.b);
  else if(t.kind==='chest') openChest(t.b);
  else if(t.kind==='cart'){ S.cart.hitched=!S.cart.hitched;
    toast(S.cart.hitched?'Cart hitched. +70 kg':'Cart left here.'); }
  refreshHUD(); save();
}
$('actionBtn').addEventListener('click', doAction);

function enterCave(){
  S.valleyPos={...S.pos}; S.mode='cave'; S.flags.cave=true; unlockJournal('cave');
  const e=caveToWorld(CAVE.entry.x,CAVE.entry.z); S.pos={x:e.x,z:e.z-1.5}; S.heading=0;
  valley.group.visible=false; builtGroup.visible=false; cave.group.visible=true; cartMesh.visible=false;
  scene.background.set(0x0a0a0c); scene.fog.color.set(0x0a0a0c); scene.fog.near=12; scene.fog.far=46;
  camPitch=.72; toast('The old mine. Dig where the rock looks rich.');
}
function leaveCave(){
  S.mode='valley';
  S.pos=S.valleyPos||{x:MINE.x,z:MINE.z+5}; S.heading=Math.PI;
  valley.group.visible=true; builtGroup.visible=true; cave.group.visible=false;
  scene.fog.near=55; scene.fog.far=210; camPitch=.42;
}

// ---------------- building ----------------
let buildMode=null, ghost=null, ghostRot=0, ghostValid=false, ghostPos={x:0,z:0};
function startBuild(type){
  cancelBuild(); closePanel();
  if (S.mode!=='valley'){ toast('Not down here.'); return; }
  buildMode=type; ghostRot=0;
  ghost=pieceMesh(type);
  ghost.traverse(o=>{ if(o.isMesh){ o.material=new T.MeshLambertMaterial(
    {color:0x7fd8a0,transparent:true,opacity:.55,depthWrite:false}); } });
  scene.add(ghost);
  $('buildBar').style.display='flex';
  $('buildName').textContent=PIECES[type].name;
  camPitch=Math.max(camPitch,.68);
}
function cancelBuild(){
  if(ghost) scene.remove(ghost);
  ghost=null; buildMode=null; $('buildBar').style.display='none';
}
function rotateGhost(){ ghostRot=(ghostRot+Math.PI/4)%(Math.PI*2); }
function updateGhost(){
  if(!ghost) return;
  const f={x:-Math.sin(camYaw),z:-Math.cos(camYaw)};
  const snap=PIECES[buildMode].snap;
  ghostPos.x=Math.round((S.pos.x+f.x*4.6)/snap)*snap;
  ghostPos.z=Math.round((S.pos.z+f.z*4.6)/snap)*snap;
  ghost.position.set(ghostPos.x,terrainH(ghostPos.x,ghostPos.z),ghostPos.z);
  ghost.rotation.y=ghostRot;
  const p=PIECES[buildMode];
  ghostValid = canAfford(p.cost) && terrainH(ghostPos.x,ghostPos.z)<8 &&
    (!p.nearRiver || riverDist(ghostPos.x,ghostPos.z)<9) &&
    (p.nearRiver || riverDist(ghostPos.x,ghostPos.z)>2.6) &&
    !S.built.some(b=>b.type===buildMode && Math.hypot(b.x-ghostPos.x,b.z-ghostPos.z)<1.2);
  ghost.traverse(o=>{ if(o.isMesh) o.material.color.set(ghostValid?0x7fd8a0:0xd86a5a); });
}
function placeGhost(){
  if(!buildMode) return;
  if(!ghostValid){ toast(PIECES[buildMode].nearRiver && riverDist(ghostPos.x,ghostPos.z)>=9
    ? 'The saw needs the river.' : 'Cannot build there, or not enough materials.'); return; }
  placePiece(buildMode,ghostPos.x,ghostPos.z,ghostRot);
  if(!canAfford(PIECES[buildMode].cost)) cancelBuild();
}
function placePiece(type,x,z,rot=0,free=false){
  if(!free){ if(!canAfford(PIECES[type].cost)) return null; pay(PIECES[type].cost); }
  const b={id:S.nextId++,type,x,z,rot,queue:[],out:{},store:{},jobT:0};
  S.built.push(b); addBuiltMesh(b); xp('building',8);
  thunk(66,.16,'triangle',.2); toast(PIECES[type].name+' built');
  refreshHUD(); save(); return b;
}
$('rotateBtn').addEventListener('click',rotateGhost);
$('placeBtn').addEventListener('click',placeGhost);
$('cancelBuildBtn').addEventListener('click',cancelBuild);

// machines run their queues over time, factory-style
function tickMachines(dt){
  for(const b of S.built){
    if(!MACHINES[b.type] || !b.queue?.length) continue;
    const job=MACHINES[b.type].jobs.find(j=>j.id===b.queue[0]);
    if(!job){ b.queue.shift(); continue; }
    b.jobT=(b.jobT||0)+dt;
    if(b.jobT>=job.secs){
      b.jobT=0; b.queue.shift();
      for(const [k,v] of Object.entries(job.out)){ b.out[k]=(b.out[k]||0)+v; S.stats[k]=(S.stats[k]||0)+v; }
      xp('smithing',5); toast(`${MACHINES[b.type].name}: ${job.name} done`);
      if(panelMachine===b) openMachine(b);
    }
  }
}

// ---------------- UI panels ----------------
let panelTab='pack', panelMachine=null, panelChest=null;
function openPanel(tab='pack'){
  panelTab=tab; panelMachine=null; panelChest=null;
  $('panel').classList.remove('hidden'); renderPanel();
}
function closePanel(){ $('panel').classList.add('hidden'); panelMachine=null; panelChest=null; }
$('closePanel').addEventListener('click',closePanel);
$('menuBtn').addEventListener('click',()=>openPanel('pack'));

const costHtml=c=>Object.entries(c).map(([k,v])=>
  `<span class="${count(k)>=v?'':'gold'}">${v} ${ITEMS[k].name.toLowerCase()}</span>`).join(' · ');

function renderPanel(){
  const tabs=[['pack','PACK'],['build','BUILD'],['journal','JOURNAL'],['save','SAVE']];
  $('tabs').innerHTML=tabs.map(([id,n])=>
    `<button data-tab="${id}" class="${panelTab===id&&!panelMachine&&!panelChest?'on':''}">${n}</button>`).join('');
  $('tabs').querySelectorAll('button').forEach(b=>b.onclick=()=>openPanel(b.dataset.tab));
  const body=$('panelBody');
  if(panelMachine) return renderMachine(body,panelMachine);
  if(panelChest) return renderChest(body,panelChest);

  if(panelTab==='pack'){
    const rows=Object.keys(ITEMS).filter(k=>count(k)>0).map(k=>
      `<div class="row"><div class="grow">${ITEMS[k].name}<small>${ITEMS[k].kg} kg each</small></div><b>${count(k)}</b></div>`).join('')
      || '<p class="mut">Empty. The valley provides.</p>';
    const skills=Object.keys(SKILLS).map(k=>{ const l=skillLvl(k);
      const cur=(S.skills[k]||0)-24*(l-1)**2, need=24*l*l-24*(l-1)**2;
      return `<div class="row"><div class="grow">${SKILLS[k]} <span class="gold">lv ${l}</span>
        <div class="bar"><i style="width:${clamp(cur/need*100,0,100)}%"></i></div></div></div>`; }).join('');
    const crafts=RECIPES.filter(r=>r.where==='hand' && !(r.special==='cart'&&S.cart.exists)).map(r=>
      `<div class="row"><div class="grow">${r.name}<small>${costHtml(r.in)}${r.note?' — '+r.note:''}</small></div>
       <button data-craft="${r.id}" ${canAfford(r.in)?'':'disabled'}>Make</button></div>`).join('');
    body.innerHTML=`<h2>Pack</h2>
      <p class="mut">${weight().toFixed(1)} / ${capacity()} kg${S.cart.hitched?' (cart hitched)':''} ·
      pickaxe ${['','stone','copper','iron'][S.tools.pick]} · axe ${['','stone','copper','iron'][S.tools.axe]}</p>
      ${rows}<h3>MAKE</h3>${crafts}<h3>SKILLS — they grow by doing</h3>${skills}`;
  }
  else if(panelTab==='build'){
    body.innerHTML=`<h2>Build</h2><p class="mut">Pick a piece, walk it into place, rotate, place. Walls are solid, doors open, roofs lift away when you step inside.</p>`+
      Object.entries(PIECES).map(([id,p])=>
      `<div class="row"><div class="grow">${p.name}<small>${costHtml(p.cost)}${p.note?' — '+p.note:''}</small></div>
       <button data-build="${id}" ${canAfford(p.cost)?'':'disabled'}>Build</button></div>`).join('');
  }
  else if(panelTab==='journal'){
    body.innerHTML=`<h2>Journal</h2>`+JOURNAL.filter(j=>S.journal.includes(j.id)).map(j=>
      `<h3>${j.title.toUpperCase()}</h3><p>${j.text}</p>`).join('')+
      `<h3>THE ROAD AHEAD</h3><p class="mut">Village and workers. A railway of your own laying. Belts and drills.
       An airship under humming crystal, to the islands in the sky. Then power, a launch pad, the Moon —
       and with what the Moon gives up, Mars.</p>`;
  }
  else {
    body.innerHTML=`<h2>Save</h2><p class="mut">Saved on this device as you play. Export a file to keep it safe or move it.</p>
      <button class="bigBtn" data-act="export">Export save file</button>
      <button class="bigBtn" data-act="import">Import save file</button>
      <input type="file" id="importFile" accept=".json,application/json" class="hidden">
      <button class="bigBtn" data-act="reset">New game (erases this valley)</button>
      <p class="mut">PC: WASD move · drag mouse to look · E use · B build · R rotate · Shift run<br>
      Phone: left thumb moves · drag to look · big button uses what is in front of you.</p>`;
  }
  wirePanel(body);
}
function renderMachine(body,b){
  const m=MACHINES[b.type];
  const jobs=m.jobs.map(j=>`<div class="row"><div class="grow">${j.name}
    <small>${costHtml(j.in)} → ${fmtCost(j.out,ITEMS)} · ${j.secs}s</small></div>
    <button data-queue="${j.id}" ${canAfford(j.in)?'':'disabled'}>Queue</button></div>`).join('');
  const bench=b.type==='forge' ? `<h3>AT THE ANVIL</h3>`+RECIPES.filter(r=>r.where==='forge').map(r=>{
      const [,tool,lvl]=r.special.split(':');
      const owned=S.tools[tool]>=+lvl;
      return `<div class="row"><div class="grow">${r.name}<small>${costHtml(r.in)}</small></div>
        <button data-craft="${r.id}" ${canAfford(r.in)&&!owned?'':'disabled'}>${owned?'Owned':'Forge'}</button></div>`; }).join('') : '';
  const out=Object.entries(b.out||{}).filter(([,v])=>v>0);
  body.innerHTML=`<h2>${m.name}</h2>
    <p class="mut">${b.queue?.length?`Working: ${b.queue.length} job${b.queue.length>1?'s':''} queued.`:'Idle. Queue a job and walk away — it works without you.'}</p>
    ${jobs}
    ${out.length?`<div class="row"><div class="grow">Ready: ${out.map(([k,v])=>`${v} ${ITEMS[k].name}`).join(', ')}</div>
      <button data-act="collect">Collect</button></div>`:''}${bench}`;
  wirePanel(body);
}
function renderChest(body,b){
  const rows=Object.entries(b.store||{}).filter(([,v])=>v>0).map(([k,v])=>
    `<div class="row"><div class="grow">${ITEMS[k].name}</div><b>${v}</b></div>`).join('')
    || '<p class="mut">Empty.</p>';
  body.innerHTML=`<h2>Storage chest</h2>${rows}
    <button class="bigBtn" data-act="deposit">Deposit everything in my pack</button>
    <button class="bigBtn" data-act="withdraw">Take everything</button>`;
  wirePanel(body);
}
function openMachine(b){ panelMachine=b; panelChest=null; $('panel').classList.remove('hidden'); renderPanel(); }
function openChest(b){ panelChest=b; panelMachine=null; $('panel').classList.remove('hidden'); renderPanel(); }

function craft(id){
  const r=RECIPES.find(x=>x.id===id); if(!r||!canAfford(r.in)) return;
  pay(r.in);
  if(r.special==='cart'){ S.cart={exists:true,x:S.pos.x+2,z:S.pos.z+2,hitched:true}; toast('Hand cart built and hitched.'); }
  else if(r.special?.startsWith('tool:')){ const [,tool,lvl]=r.special.split(':');
    S.tools[tool]=+lvl; xp('smithing',14); toast(r.name+' forged.'); thunk(420,.2,'square',.06); }
  else for(const [k,v] of Object.entries(r.out)) gain(k,v);
  save(); renderPanel(); refreshHUD();
}
function wirePanel(body){
  body.querySelectorAll('[data-craft]').forEach(b=>b.onclick=()=>craft(b.dataset.craft));
  body.querySelectorAll('[data-build]').forEach(b=>b.onclick=()=>startBuild(b.dataset.build));
  body.querySelectorAll('[data-queue]').forEach(b=>b.onclick=()=>{
    const m=MACHINES[panelMachine.type], j=m.jobs.find(x=>x.id===b.dataset.queue);
    if(!canAfford(j.in)) return; pay(j.in);
    panelMachine.queue=panelMachine.queue||[]; panelMachine.queue.push(j.id);
    thunk(90,.12); save(); renderPanel(); });
  body.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>{
    const a=b.dataset.act;
    if(a==='collect'){ for(const [k,v] of Object.entries(panelMachine.out)) if(v>0) S.inv[k]=count(k)+v;
      panelMachine.out={}; }
    if(a==='deposit'){ for(const k of Object.keys(S.inv)){ if(count(k)>0){ panelChest.store[k]=(panelChest.store[k]||0)+count(k); S.inv[k]=0; } } }
    if(a==='withdraw'){ for(const [k,v] of Object.entries(panelChest.store)) S.inv[k]=count(k)+v; panelChest.store={}; }
    if(a==='export'){ save();
      const blob=new Blob([serialize()],{type:'application/json'});
      const u=URL.createObjectURL(blob), l=document.createElement('a');
      l.href=u; l.download='marrowdeep-save.json'; l.click(); URL.revokeObjectURL(u); return; }
    if(a==='import'){ $('importFile').click(); return; }
    if(a==='reset'){ if(confirm('Erase this valley and start again?')){
      localStorage.removeItem(SAVE_KEY); location.reload(); } return; }
    save(); renderPanel(); refreshHUD();
  });
  const f=$('importFile');
  if(f) f.onchange=()=>{ const file=f.files[0]; if(!file) return;
    file.text().then(t=>{ try{ const data=JSON.parse(t);
      if(data && data.inv && data.pos){ localStorage.setItem(SAVE_KEY,JSON.stringify(data)); location.reload(); }
      else toast('That is not a Marrowdeep save.'); }catch(e){ toast('That is not a Marrowdeep save.'); } }); };
}

// ---------------- HUD, objectives, sky ----------------
function refreshHUD(){
  while (S.objective < OBJECTIVES.length-1 && OBJECTIVES[S.objective].done(S)) {
    S.objective++; toast('Objective: ' + OBJECTIVES[S.objective].text); thunk(520,.25,'sine',.08);
  }
  $('objective').innerHTML = '<b>◇</b> ' + OBJECTIVES[S.objective].text;
  const h=Math.floor(S.time), m=Math.floor((S.time-h)*60);
  $('status').textContent =
    `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')} · ${weight().toFixed(0)}/${capacity()} kg` +
    (S.mode==='cave' ? ' · the old mine' : '');
}
const skyDay=new T.Color(0x98a49c), skyDusk=new T.Color(0xc08a64),
      skyNight=new T.Color(0x141824), skyTmp=new T.Color();
function updateSky(){
  if (S.mode==='cave'){ hemi.intensity=.52; sun.intensity=0; lantern.intensity=2.6; return; }
  const t=S.time, day=smooth(5.6,8,t)*(1-smooth(18.4,20.6,t));
  const dusk=clamp(1-Math.abs(t-19.2)/1.8,0,1)+clamp(1-Math.abs(t-6.6)/1.6,0,1);
  skyTmp.copy(skyNight).lerp(skyDay,day).lerp(skyDusk,clamp(dusk,0,1)*.55);
  scene.background.copy(skyTmp); scene.fog.color.copy(skyTmp);
  const a=(t-6)/12*Math.PI;
  sun.position.set(S.pos.x+Math.cos(a)*90, Math.sin(a)*85+6, S.pos.z+38);
  sun.target.position.set(S.pos.x,0,S.pos.z);
  sun.intensity=.08+day*.78; sun.color.setHSL(.09,.55,.62+day*.14);
  hemi.intensity=.22+day*.4;
  lantern.intensity = day<.35 ? 1.15 : 0;
  fireLights.forEach((l,i)=>l.intensity=(day<.6?1.2:.55)+Math.sin(performance.now()*.011+i*2)*.18);
}

// ---------------- main loop ----------------
let last=performance.now(), hudT=0;
function frame(now){
  requestAnimationFrame(frame);
  const dt=Math.min(.05,(now-last)/1000); last=now;
  if (started){
    move(dt); tickMachines(dt);
    S.time=(S.time+dt/50)%24;            // a day in twenty real minutes
    swingCd-=dt; swingT=Math.max(0,swingT-dt*3.2);
    target = buildMode ? null : findTarget();
    const ab=$('actionBtn');
    if (target){ ab.style.display='block'; ab.textContent=target.label; } else ab.style.display='none';
    P.axe.visible = target?.kind==='tree'; P.pick.visible = !P.axe.visible;
    updateGhost();
    // landmarks notice you
    if (S.mode==='valley'){
      if (Math.hypot(S.pos.x-TOWER.x,S.pos.z-TOWER.z)<9) unlockJournal('tower');
      if (Math.hypot(S.pos.x-STONES.x,S.pos.z-STONES.z)<8) S.flags.stones=true;
    }
    hudT-=dt; if(hudT<=0){ hudT=.5; refreshHUD(); }
  }
  // player pose
  const y=playerY();
  P.g.position.set(S.pos.x,y,S.pos.z); P.g.rotation.y=S.heading;
  const sw=moving?Math.sin(walkPhase)*.62:0;
  P.legL.rotation.x=sw; P.legR.rotation.x=-sw;
  P.armL.rotation.x=-sw*.75;
  const chop=swingT>0?Math.sin((1-swingT)*Math.PI)*-2.1:0;
  P.armR.rotation.x=sw*.75+chop;
  P.hips.position.y=.92+(moving?Math.abs(Math.sin(walkPhase))*.07:Math.sin(now*.0016)*.015);
  P.hips.rotation.x=swingT>0?Math.sin((1-swingT)*Math.PI)*.28:(moving?.09:0);
  lantern.position.set(S.pos.x,y+2.1,S.pos.z);
  // cart trails behind
  if (S.cart.exists && S.mode==='valley'){
    cartMesh.visible=true;
    if (S.cart.hitched){
      const bx=S.pos.x+Math.sin(S.heading)*2.6, bz=S.pos.z+Math.cos(S.heading)*2.6;
      S.cart.x=lerp(S.cart.x,bx,Math.min(1,dt*3.4)); S.cart.z=lerp(S.cart.z,bz,Math.min(1,dt*3.4));
    }
    cartMesh.position.set(S.cart.x,terrainH(S.cart.x,S.cart.z),S.cart.z);
    cartMesh.rotation.y=Math.atan2(S.pos.x-S.cart.x,S.pos.z-S.cart.z)+Math.PI;
  } else cartMesh.visible=false;
  // doors open, roofs lift away indoors, wheels turn, fires breathe
  for (const b of S.built){
    const m=b._mesh; if(!m) continue;
    if (m.userData.door){
      const near=Math.hypot(S.pos.x-b.x,S.pos.z-b.z)<2.4;
      m.userData.door.rotation.y=lerp(m.userData.door.rotation.y, near?-1.9:0, Math.min(1,dt*6));
    }
    if (b.type==='roof') m.visible = !(Math.abs(S.pos.x-b.x)<2.1 && Math.abs(S.pos.z-b.z)<2.1 && S.mode==='valley');
    if (m.userData.wheel){ m.userData.wheel.rotation.x+=dt*1.4;
      if(m.userData.blade) m.userData.blade.rotation.z+=dt*(b.queue?.length?14:1.2); }
    if (m.userData.fire && b.type==='campfire')
      m.userData.fire.scale.set(1+Math.sin(now*.013)*.12,1+Math.sin(now*.017)*.2,1);
  }
  valley.heart.rotation.y+=dt*.7;
  valley.heart.position.y=1.1+Math.sin(now*.0012)*.16;
  valley.skyIslands.forEach((s,i)=>s.position.y+=Math.sin(now*.0003+i*2)*dt*.35);
  valley.clouds.forEach(c=>{ c.position.x+=dt*1.1; if(c.position.x>190)c.position.x=-190; });
  for(let i=chips.length-1;i>=0;i--){ const c=chips[i]; c.life-=dt;
    c.vy-=11*dt; c.m.position.x+=c.vx*dt; c.m.position.y+=c.vy*dt; c.m.position.z+=c.vz*dt;
    c.m.rotation.x+=dt*9; if(c.life<=0){ scene.remove(c.m); chips.splice(i,1); } }
  updateSky();
  // camera: third person, pulled back for building and the cave
  let dist=buildMode?17:(S.mode==='cave'?11.5:9.5);
  if (S.mode==='valley'){ // pull in rather than sit inside a tree
    for(let f=.42;f<=1;f+=.12){
      const px=S.pos.x+Math.sin(camYaw)*dist*f, pz=S.pos.z+Math.cos(camYaw)*dist*f;
      if (valley.trees.some(t=>t.hp>0 && Math.hypot(t.x-px,t.z-pz)<.85)){ dist=Math.max(4.6,dist*(f-.14)); break; }
    }
  } else {
    const cell=worldToCave(S.pos.x,S.pos.z), key=cell.x+','+cell.z;
    if (key!==frame._caveCell){ frame._caveCell=key; cave.refresh(dugSet,S.pos.z); }
  }
  const cp=Math.cos(camPitch), sp=Math.sin(camPitch);
  const cx=S.pos.x+Math.sin(camYaw)*dist*cp, cz=S.pos.z+Math.cos(camYaw)*dist*cp;
  let cy=y+1.7+dist*sp;
  if (S.mode==='valley') cy=Math.max(cy, terrainH(cx,cz)+1.4);
  camera.position.lerp(new T.Vector3(cx,cy,cz), started?Math.min(1,dt*7):1);
  camera.lookAt(S.pos.x,y+1.8,S.pos.z);
  renderer.render(scene,camera);
}
if (S.mode==='cave'){ const p={...S.pos}; enterCave(); S.pos=p; }
refreshHUD();
requestAnimationFrame(frame);

$('playBtn').addEventListener('click',()=>{
  started=true; $('title').style.display='none'; $('hud').style.display='block'; thunk(330,.3,'sine',.08);
  toast(OBJECTIVES[S.objective].text);
});

// test hooks (also handy in the browser console while developing)
window.__MD = {
  get state(){ return S; }, save, terrainH,
  start(){ started=true; $('title').style.display='none'; $('hud').style.display='block'; },
  give(k,n){ gain(k,n,true); refreshHUD(); },
  teleport(x,z){ S.pos={x,z}; },
  setTime(t){ S.time=t; },
  camera(yaw,pitch){ if(yaw!==undefined)camYaw=yaw; if(pitch!==undefined)camPitch=pitch; },
  target(){ return findTarget(); },
  act(){ target=findTarget(); swingCd=0; doAction(); return target?.kind; },
  place(type,x,z,rot=0,free=true){ return placePiece(type,x,z,rot,free)?.id; },
  queue(id,job){ const b=S.built.find(x=>x.id===id); const j=MACHINES[b.type].jobs.find(x=>x.id===job);
    if(!canAfford(j.in)) return false; pay(j.in); b.queue.push(job); return true; },
  tick(s){ tickMachines(s); },
  collect(id){ const b=S.built.find(x=>x.id===id);
    for(const [k,v] of Object.entries(b.out)) S.inv[k]=count(k)+v; b.out={}; },
  craft, enterCave, leaveCave, startBuild,
  trees:valley.trees, nodes:valley.nodes, dug:()=>[...dugSet],
  panel:openPanel,
};
