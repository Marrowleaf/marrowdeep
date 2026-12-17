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
  return { v:2, mode:'valley', pos:{x:CAMP.x, z:CAMP.z+5}, valleyPos:null, heading:0,
    time:9.2, playSecs:0, inv:{wood:0,stone:0}, storage:{}, stats:{}, flags:{}, journal:['start'],
    skills:{mining:0,woodcutting:0,building:0,smithing:0}, tools:{pick:1,axe:1},
    felled:[], nodeHp:{}, regrow:{trees:{},nodes:{}}, built:[], dug:caveStart(), caveHp:{},
    supports:[], objective:0, cart:{exists:false,x:0,z:0,hitched:false}, nextId:1 };
}
// v1 pilot saves must keep loading. Objective indices are remapped rather
// than recomputed, so nobody is sent backwards for skipping an optional step.
function migrate(raw){
  const base=freshState(), s=Object.assign(base, raw||{});
  s.inv={...base.inv,...(raw?.inv||{})}; s.stats={...(raw?.stats||{})};
  s.flags={...(raw?.flags||{})}; s.skills={...base.skills,...(raw?.skills||{})};
  s.tools={...base.tools,...(raw?.tools||{})}; s.cart={...base.cart,...(raw?.cart||{})};
  s.regrow={trees:{...(raw?.regrow?.trees||{})},nodes:{...(raw?.regrow?.nodes||{})}};
  s.supports=Array.isArray(raw?.supports)?raw.supports:[];
  s.playSecs=+s.playSecs||0;
  s.built=(Array.isArray(s.built)?s.built:[]).map(b=>({queue:[],out:{},store:{},jobT:0,rot:0,...b}));
  if ((raw?.v||1) < 2) s.objective=[0,1,2,3,4,6,9,10,11,12][clamp(raw?.objective||0,0,9)] ?? 0;
  s.objective=clamp(s.objective||0,0,OBJECTIVES.length-1);
  // Anything already exhausted in an old save gets a regrowth time too:
  // the valley can never be stripped into a soft-lock.
  for (const id of s.felled||[]) if (s.regrow.trees[id]===undefined) s.regrow.trees[id]=s.playSecs+120;
  for (const [id,hp] of Object.entries(s.nodeHp||{}))
    if (hp<=0 && s.regrow.nodes[id]===undefined) s.regrow.nodes[id]=s.playSecs+150;
  s.v=2; return s;
}
let S = freshState();
try { const raw = localStorage.getItem(SAVE_KEY); if (raw) S = migrate(JSON.parse(raw)); } catch(e) {}
const serialize = () => JSON.stringify(S, (k,v) => k.startsWith('_') ? undefined : v);
const save = () => { try { localStorage.setItem(SAVE_KEY, serialize()); } catch(e) {} };
setInterval(save, 8000);

const count = k => S.inv[k] || 0;
const weight = () => Object.entries(S.inv).reduce((a,[k,v]) => a + (ITEMS[k]?.kg||0)*v, 0);
const capacity = () => 55 + (S.cart.exists && S.cart.hitched ? 70 : 0) + (S.flags.attuned ? 15 : 0);
// Weight slows you before it stops you. Digging is never hard-blocked (see
// doAction), so a full pack deep in the cave cannot trap the player.
const hardCapacity = () => capacity() + 18;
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
for (const k of S.supports){ const [x,z]=k.split(',').map(Number); if (Number.isFinite(x)) cave.supportAt(x,z); }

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
    l.position.set(b.x, terrainH(b.x,b.z)+1.4, b.z); scene.add(l); fireLights.push(l); b._light=l;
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
const chips=[], chipGeo=new T.BoxGeometry(.09,.09,.09), chipMats={};
function burst(x,y,z,color=0x9a8a6a){
  chipMats[color]=chipMats[color]||new T.MeshBasicMaterial({color});
  for(let i=0;i<9;i++){ const m=new T.Mesh(chipGeo,chipMats[color]);
    m.position.set(x,y,z); scene.add(m);
    chips.push({m,vx:(Math.random()-.5)*3.4,vy:2+Math.random()*2.4,vz:(Math.random()-.5)*3.4,life:.55}); }
}

// ---------------- input ----------------
// Phone: a floating joystick wherever the left thumb lands, camera drag on
// the right, each tracked by its own pointer id so they never fight. The
// MENU/action/build buttons sit above the canvas and never start a drag.
// PC: WASD + mouse drag. Holding the big button (or E) keeps working.
let camYaw=.35, camPitch=.42, started=false;
const keys={}; const joyVec={x:0,y:0,mag:0,sprint:0};
let actionHeld=false;
addEventListener('keydown',e=>{ const k=e.key.toLowerCase(); keys[k]=true;
  if(e.repeat) return;
  if(k==='e') doAction();
  if(k==='b') openPanel('build');
  if(e.key==='Escape'){ closePanel(); cancelBuild(); }
  if(k==='r' && buildMode) rotateGhost();
  if(e.key==='Enter' && buildMode) placeGhost();
});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
addEventListener('blur',()=>{ for(const k in keys) keys[k]=false; actionHeld=false; endJoy(); drag=null; });

const joy=$('joy'), knob=$('joyKnob');
let drag=null, joyId=null, joyCentre={x:0,y:0};
const JOY_R=58, JOY_DEAD=.14;
function placeJoy(x,y){
  joyCentre={x:clamp(x,66,innerWidth-66), y:clamp(y,80,innerHeight-70)};
  joy.style.left=(joyCentre.x-JOY_R-1)+'px'; joy.style.top=(joyCentre.y-JOY_R-1)+'px';
  joy.style.bottom='auto'; joy.classList.add('live');
}
function joyMove(e){
  let dx=(e.clientX-joyCentre.x)/JOY_R, dy=(e.clientY-joyCentre.y)/JOY_R;
  const raw=Math.hypot(dx,dy);
  if(raw>1){ dx/=raw; dy/=raw; }
  const m=Math.min(1,raw);
  // deadzone rescaled so the first useful movement is gentle, not a jump;
  // the outer ring is the sprint, eased in rather than a cliff edge
  joyVec.mag = m<=JOY_DEAD ? 0 : (m-JOY_DEAD)/(1-JOY_DEAD);
  joyVec.sprint = clamp((m-.82)/.18,0,1);
  joyVec.x = joyVec.mag ? dx/(m||1) : 0;
  joyVec.y = joyVec.mag ? dy/(m||1) : 0;
  knob.style.transform=`translate(calc(-50% + ${dx*36}px), calc(-50% + ${dy*36}px))`;
  joy.classList.toggle('sprint', joyVec.sprint>.5);
}
function endJoy(){ joyId=null; joyVec.x=joyVec.y=joyVec.mag=joyVec.sprint=0;
  knob.style.transform='translate(-50%,-50%)'; joy.classList.remove('live','sprint'); }
canvas.addEventListener('pointerdown',e=>{
  try{ canvas.setPointerCapture(e.pointerId); }catch(err){}
  if(e.pointerType==='touch' && e.clientX<innerWidth*.45 && joyId===null){
    joyId=e.pointerId; placeJoy(e.clientX,e.clientY); joyMove(e);
  } else if(!drag) drag={id:e.pointerId,x:e.clientX,y:e.clientY};
});
canvas.addEventListener('pointermove',e=>{
  if(e.pointerId===joyId){ joyMove(e); return; }
  if(!drag||e.pointerId!==drag.id) return;
  camYaw -= (e.clientX-drag.x)*.0055;
  camPitch = clamp(camPitch + (e.clientY-drag.y)*.0038, .08, 1.15);
  drag.x=e.clientX; drag.y=e.clientY;
});
const pointerEnd=e=>{ if(e.pointerId===joyId) endJoy(); if(drag&&e.pointerId===drag.id) drag=null; };
canvas.addEventListener('pointerup',pointerEnd);
canvas.addEventListener('pointercancel',pointerEnd);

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
  let ix=0, iz=0, throttle=0, sprint=0;
  if (joyVec.mag>0){ ix=joyVec.x; iz=joyVec.y; throttle=joyVec.mag; sprint=joyVec.sprint; }
  let kx=0,kz=0;
  if(keys['w']||keys['arrowup']) kz-=1; if(keys['s']||keys['arrowdown']) kz+=1;
  if(keys['a']||keys['arrowleft']) kx-=1; if(keys['d']||keys['arrowright']) kx+=1;
  if (kx||kz){ const m=Math.hypot(kx,kz); ix=kx/m; iz=kz/m; throttle=1; sprint=keys['shift']?1:0; }
  moving=throttle>0;
  if(!moving) return;
  const f={x:-Math.sin(camYaw), z:-Math.cos(camYaw)}, r={x:-f.z, z:f.x};
  const dx=f.x*(-iz)+r.x*ix, dz=f.z*(-iz)+r.z*ix;
  const w=weight(), cap=capacity();
  const heavy = w>cap ? .58 : w>cap*.85 ? .8 : 1;
  const wading = S.mode==='valley' && riverDist(S.pos.x,S.pos.z)<2.4 ? .6 : 1;
  // analog walk, full tilt sprints; keyboard is full walk, Shift sprints
  const speed=((2.1+3.7*throttle) + 2.9*sprint)*heavy*wading;
  // small substeps + resolve twice: you slide round trunks and along walls
  // instead of snagging on the first collider that pushes you into another
  const steps=Math.max(1,Math.ceil(dt/.016)), h=dt/steps;
  for(let i=0;i<steps;i++){
    const ox=S.pos.x, oz=S.pos.z;
    S.pos.x+=dx*speed*h; S.pos.z+=dz*speed*h;
    if (S.mode==='valley'){
      if (terrainH(S.pos.x,S.pos.z) > 9.5 && terrainH(ox,oz) <= 9.5){
        // cliffs block the axis that climbs them, not the whole move
        if (terrainH(S.pos.x,oz) <= 9.5) S.pos.z=oz;
        else if (terrainH(ox,S.pos.z) <= 9.5) S.pos.x=ox;
        else { S.pos.x=ox; S.pos.z=oz; }
      }
      collideValley(); collideValley();
    } else { collideCave(); collideCave(); }
  }
  const target=Math.atan2(dx,dz)+Math.PI;
  let d=target-S.heading; while(d>Math.PI)d-=6.283; while(d<-Math.PI)d+=6.283;
  S.heading+=d*Math.min(1,dt*14);
  walkPhase+=dt*speed*1.7;
}
// ---------------- targeting & actions ----------------
let target=null;
const TOOL_DMG={pick:[0,1.25,2.2,3.6], axe:[0,1.4,2.3,4.2]};
const toolDamage=(tool,skill)=>TOOL_DMG[tool][S.tools[tool]]+(skillLvl(skill)-1)*.08;
const hitsLeft=(hp,dmg)=>Math.max(1,Math.ceil(hp/dmg-.001));
const hitLabel=(base,hp,dmg)=>`${base}\n${hitsLeft(hp,dmg)} hit${hitsLeft(hp,dmg)>1?'s':''}`;
// a plain ground ring so it is never a guess what the big button will do
const targetRing=new T.Mesh(new T.RingGeometry(.72,.9,20),
  new T.MeshBasicMaterial({color:0xe9c46a,transparent:true,opacity:.9,depthWrite:false,side:T.DoubleSide}));
targetRing.rotation.x=-Math.PI/2; targetRing.visible=false; scene.add(targetRing);

function findTarget(){
  const p=S.pos; let best=null, bs=-1e9;
  const fx=-Math.sin(S.heading), fz=-Math.cos(S.heading);
  // Obvious beats nearest: what you are facing wins, real interactables
  // (mine mouth, forge, chest) outrank a tree you happen to stand beside,
  // and things well behind you are not offered at all.
  const consider=(t,x,z,range,bonus=0)=>{ const d=Math.hypot(p.x-x,p.z-z);
    if(d>range) return;
    const facing=d<.2?1:((x-p.x)*fx+(z-p.z)*fz)/d;
    if(d>1.5 && facing<-.35) return;
    const score=bonus+facing*1.7-d*.85;
    if(score>bs){ bs=score; best={...t,x,z}; } };
  if (S.mode==='cave'){
    const e=caveToWorld(CAVE.entry.x,CAVE.entry.z);
    const ed=Math.hypot(p.x-e.x,p.z-e.z);
    const eFacing=ed<.2?1:((e.x-p.x)*fx+(e.z-p.z)*fz)/ed;
    if (ed<1.7 || (ed<2.9 && eFacing>.2)) return {kind:'exit',label:'LEAVE',x:e.x,z:e.z};
    const c=worldToCave(p.x,p.z);
    let bb=null, cs=-1e9;
    for(let x=c.x-2;x<=c.x+2;x++) for(let z=c.z-2;z<=c.z+2;z++){
      if(x<0||z<0||x>=CAVE.W||z>=CAVE.D||dugSet.has(cellKey(x,z))) continue;
      // only rock that touches a dug tunnel: no digging through solid earth
      // into isolated pockets, no way to wall yourself out of the mine
      if(![[1,0],[-1,0],[0,1],[0,-1]].some(([a,b])=>dugSet.has(cellKey(x+a,z+b)))) continue;
      const w=caveToWorld(x,z), d=Math.hypot(p.x-w.x,p.z-w.z);
      if(d>3.6) continue;
      const facing=((w.x-p.x)*fx+(w.z-p.z)*fz)/(d||1);
      if(d>1.8 && facing<-.15) continue;
      const vein=veins[cellKey(x,z)];
      const score=facing*2.4-d*.6+(vein?.25:0);
      if(score>cs){ cs=score;
        const hp=S.caveHp[cellKey(x,z)] ?? (vein==='skyCrystal'?5:3);
        bb={kind:'dig',cx:x,cz:z,x:w.x,z:w.z,
          label:hitLabel(vein?'MINE '+ITEMS[vein].name.split(' ')[0].toUpperCase():'DIG',
            hp,toolDamage('pick','mining'))}; }
    }
    return bb;
  }
  consider({kind:'mine',label:'ENTER MINE'}, MINE.x, MINE.z+2.5, 3.8, 1.4);
  consider({kind:'stones',
    label:(count('skyCrystal')>0 && !S.flags.attuned)?'ATTUNE CRYSTAL':'LISTEN'},
    STONES.x, STONES.z, 4.5, 1.2);
  for (const t of valley.trees) if(t.hp>0)
    consider({kind:'tree',t,label:hitLabel('CHOP',t.hp,toolDamage('axe','woodcutting'))},t.x,t.z,3.0);
  for (const n of valley.nodes) if(n.hp>0)
    consider({kind:'node',n,
      label:hitLabel('MINE '+ITEMS[n.kind].name.split(' ')[0].toUpperCase(),n.hp,toolDamage('pick','mining'))},
      n.x,n.z,3.2,.15);
  for (const b of S.built){
    if (MACHINES[b.type]) consider({kind:'machine',b,
      label:MACHINES[b.type].name.toUpperCase()+(b.out&&Object.values(b.out).some(v=>v>0)?'\nready':b.queue?.length?`\n${b.queue.length} queued`:'')},b.x,b.z,3.4,.75);
    if (b.type==='chest') consider({kind:'chest',b,label:'CHEST'},b.x,b.z,2.8,.85);
  }
  if (S.cart.exists) consider({kind:'cart',label:S.cart.hitched?'UNHITCH':'HITCH CART'},S.cart.x,S.cart.z,3,.35);
  return best;
}
function swing(){ if(swingCd>0) return false; swingCd=.34; swingT=1; return true; }
function tooHeavy(){ if(weight()>=hardCapacity()){
  toast('Pack full. Chest, cart, or build something.'); return true; } return false; }

// The valley regrows out of sight, so timber and surface ore are a supply,
// not a one-time allowance the game can soft-lock on.
function tickRegrow(){
  const away=(x,z)=>S.mode==='cave'||Math.hypot(S.pos.x-x,S.pos.z-z)>18;
  for(const [id,due] of Object.entries(S.regrow.trees)){
    const t=valley.trees[id]; if(!t){ delete S.regrow.trees[id]; continue; }
    if(S.playSecs>=due && away(t.x,t.z)){ t.hp=4; valley.treeMatrix(t,true);
      S.felled=S.felled.filter(f=>+f!==+id); delete S.regrow.trees[id]; }
  }
  for(const [id,due] of Object.entries(S.regrow.nodes)){
    const n=valley.nodes[id]; if(!n){ delete S.regrow.nodes[id]; continue; }
    if(S.playSecs>=due && away(n.x,n.z)){ n.hp=n.maxHp; n.grp.visible=true; n.grp.scale.setScalar(1);
      delete S.nodeHp[id]; delete S.regrow.nodes[id]; }
  }
}

function doAction(){
  if(!started || !$('panel').classList.contains('hidden')) return;
  const t=target; if(!t) return;
  if(t.kind==='tree'){
    if(tooHeavy()||!swing()) return;
    S.heading=Math.atan2(t.t.x-S.pos.x,t.t.z-S.pos.z)+Math.PI;
    thunk(75,.1,'triangle',.2); burst(t.t.x,t.t.h+1.3,t.t.z,0x8a6a40);
    t.t.hp-=toolDamage('axe','woodcutting');
    gain('wood',1); xp('woodcutting',3);
    if(t.t.hp<=0){ valley.treeMatrix(t.t,false);
      if(!S.felled.includes(t.t.id)) S.felled.push(t.t.id);
      S.regrow.trees[t.t.id]=S.playSecs+180;
      gain('wood',3,true); thunk(52,.35,'triangle',.24); toast('Timber. +4 wood'); }
  }
  else if(t.kind==='node'){
    if(tooHeavy()||!swing()) return;
    S.heading=Math.atan2(t.n.x-S.pos.x,t.n.z-S.pos.z)+Math.PI;
    thunk(180,.07,'square',.07); thunk(70,.1); burst(t.n.x,t.n.h+1,t.n.z,0xb0a48c);
    t.n.hp-=toolDamage('pick','mining');
    gain(t.n.kind,1); if(t.n.kind!=='stone'&&Math.random()<.35) gain('stone',1,true);
    xp('mining',4);
    S.nodeHp[t.n.id]=Math.max(0,t.n.hp);
    if(t.n.hp<=0){ t.n.grp.visible=false; gain(t.n.kind,2,true);
      S.regrow.nodes[t.n.id]=S.playSecs+(t.n.kind==='stone'?150:240);
      toast(`${ITEMS[t.n.kind].name} outcrop cleared. +3`); }
    else t.n.grp.scale.setScalar(.55+.45*t.n.hp/t.n.maxHp);
  }
  else if(t.kind==='dig'){
    // never hard-blocked by weight: a full pack leaves rubble behind,
    // it does not trap you underground
    if(!swing()) return;
    S.heading=Math.atan2(t.x-S.pos.x,t.z-S.pos.z)+Math.PI;
    thunk(160,.07,'square',.07); thunk(64,.12); burst(t.x,1.4,t.z,0x8a8378);
    const k=cellKey(t.cx,t.cz), v=veins[k];
    S.caveHp[k]=(S.caveHp[k] ?? (v==='skyCrystal'?5:3))-toolDamage('pick','mining');
    xp('mining',3);
    if(S.caveHp[k]<=0){
      dugSet.add(k); S.dug=[...dugSet]; cave.refresh(dugSet,S.pos.z); delete S.caveHp[k];
      const full=weight()>=hardCapacity() && v!=='skyCrystal';
      if(full) toast('Pack full — rubble left behind.');
      else if(v==='skyCrystal'){ gain('skyCrystal',1,true); unlockJournal('crystal');
        thunk(660,.5,'sine',.14); toast('The humming crystal. Take it to the stones.'); }
      else if(v){ gain(v,3); gain('stone',1,true); }
      else gain('stone',1);
      if(count('support')>0 && (t.cx+t.cz)%3===0 && !S.supports.includes(k)){
        S.inv.support--; S.supports.push(k); cave.supportAt(t.cx,t.cz); }
      thunk(48,.3,'triangle',.22);
    }
  }
  else if(t.kind==='mine') enterCave();
  else if(t.kind==='exit') leaveCave();
  else if(t.kind==='stones'){
    S.flags.stones=true; unlockJournal('stones');
    if(count('skyCrystal')>0 && !S.flags.attuned){
      S.flags.attuned=true; unlockJournal('skyward'); thunk(660,.9,'sine',.13);
      toast('Attuned. Pack +15 kg, brighter lantern, lift frame unlocked.');
    } else { thunk(520,.8,'sine',.1);
      toast(S.flags.attuned?'The note holds steady.':'A hum in your teeth. The sky islands are real.'); }
  }
  else if(t.kind==='machine') openMachine(t.b);
  else if(t.kind==='chest') openChest(t.b);
  else if(t.kind==='cart'){ S.cart.hitched=!S.cart.hitched;
    toast(S.cart.hitched?'Cart hitched. +70 kg':'Cart left here.'); }
  refreshHUD(); save();
}
const actionBtn=$('actionBtn');
actionBtn.addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation();
  actionHeld=true; doAction(); });
for(const ev of ['pointerup','pointercancel','pointerleave'])
  actionBtn.addEventListener(ev,()=>actionHeld=false);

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
let buildMode=null, ghost=null, ghostRot=0, ghostValid=false, ghostReason='', ghostPos={x:0,z:0};
function startBuild(type){
  cancelBuild(); closePanel();
  if (S.mode!=='valley'){ toast('Not down here.'); return; }
  if (PIECES[type].locked?.(S)){ toast('Locked for now.'); return; }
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
function rotateGhost(){
  // house pieces turn in right angles, so walls stay on the grid
  const step=['foundation','wall','doorWall','roof'].includes(buildMode)?Math.PI/2:Math.PI/4;
  ghostRot=(ghostRot+step)%(Math.PI*2);
}
function updateGhost(){
  if(!ghost) return;
  const f={x:-Math.sin(camYaw),z:-Math.cos(camYaw)};
  const raw={x:S.pos.x+f.x*4.6, z:S.pos.z+f.z*4.6};
  const snap=PIECES[buildMode].snap;
  ghostPos.x=Math.round(raw.x/snap)*snap;
  ghostPos.z=Math.round(raw.z/snap)*snap;
  // magnetic house snap: roofs sit on foundations, walls take the nearest
  // foundation edge and its orientation. No nudging a ghost by eye.
  const foundations=S.built.filter(b=>b.type==='foundation');
  const near=foundations.sort((a,b)=>Math.hypot(a.x-raw.x,a.z-raw.z)-Math.hypot(b.x-raw.x,b.z-raw.z))[0];
  if(near && Math.hypot(near.x-raw.x,near.z-raw.z)<4.6){
    if(buildMode==='roof'){ ghostPos={x:near.x,z:near.z}; ghostRot=0; }
    else if(buildMode==='wall'||buildMode==='doorWall'){
      const edges=[{x:near.x,z:near.z-2,rot:0},{x:near.x,z:near.z+2,rot:0},
                   {x:near.x-2,z:near.z,rot:Math.PI/2},{x:near.x+2,z:near.z,rot:Math.PI/2}];
      const e=edges.sort((a,b)=>Math.hypot(a.x-raw.x,a.z-raw.z)-Math.hypot(b.x-raw.x,b.z-raw.z))[0];
      ghostPos={x:e.x,z:e.z}; ghostRot=e.rot;
    }
  }
  ghost.position.set(ghostPos.x,terrainH(ghostPos.x,ghostPos.z),ghostPos.z);
  ghost.rotation.y=ghostRot;
  const p=PIECES[buildMode];
  const solid=['campfire','forge','chest','sawmill','lantern','liftFrame'];
  const overlaps=S.built.some(b=>{
    const d=Math.hypot(b.x-ghostPos.x,b.z-ghostPos.z);
    if(['wall','doorWall'].includes(buildMode)) return ['wall','doorWall'].includes(b.type)&&d<1.2;
    if(solid.includes(buildMode)) return solid.includes(b.type)&&d<(buildMode==='liftFrame'||b.type==='liftFrame'?2.6:1.5);
    return b.type===buildMode&&d<2;
  });
  ghostReason =
    !canAfford(p.cost) ? 'needs '+Object.entries(p.cost).filter(([k,v])=>count(k)<v)
        .map(([k,v])=>`${v-count(k)} more ${ITEMS[k].name.toLowerCase()}`).join(', ')
    : terrainH(ghostPos.x,ghostPos.z)>=8 ? 'too steep'
    : p.nearRiver && riverDist(ghostPos.x,ghostPos.z)>=9 ? 'needs the river'
    : !p.nearRiver && riverDist(ghostPos.x,ghostPos.z)<=2.6 ? 'in the river'
    : overlaps ? 'already something there' : '';
  ghostValid=!ghostReason;
  ghost.traverse(o=>{ if(o.isMesh) o.material.color.set(ghostValid?0x7fd8a0:0xd86a5a); });
  const label=p.name+(ghostReason?' — '+ghostReason:'');
  if($('buildName').textContent!==label) $('buildName').textContent=label;
  $('placeBtn').disabled=!ghostValid;
}
function placeGhost(){
  if(!buildMode) return;
  if(!ghostValid){ toast(ghostReason||'Cannot build there.'); return; }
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
// Full refund, including anything queued, finished or stored in it.
// A mis-placed wall should cost a tap, not the materials.
function removePiece(id){
  const i=S.built.findIndex(b=>b.id===id); if(i<0) return false;
  const b=S.built[i];
  for(const [k,v] of Object.entries(PIECES[b.type].cost)) S.inv[k]=count(k)+v;
  for(const jobId of b.queue||[]){ const j=MACHINES[b.type]?.jobs.find(x=>x.id===jobId);
    if(j) for(const [k,v] of Object.entries(j.in)) S.inv[k]=count(k)+v; }
  for(const bag of [b.out||{},b.store||{}])
    for(const [k,v] of Object.entries(bag)) if(v>0) S.inv[k]=count(k)+v;
  if(b._mesh) builtGroup.remove(b._mesh);
  if(b._light){ scene.remove(b._light);
    const li=fireLights.indexOf(b._light); if(li>=0) fireLights.splice(li,1); }
  S.built.splice(i,1); toast(PIECES[b.type].name+' removed, materials back');
  refreshHUD(); save(); return true;
}
$('rotateBtn').addEventListener('click',rotateGhost);
$('placeBtn').addEventListener('click',placeGhost);
$('cancelBuildBtn').addEventListener('click',cancelBuild);

// machines run their queues over time, factory-style
function tickMachines(dt){
  for(const b of S.built){
    if(!MACHINES[b.type] || !b.queue?.length) continue;
    let left=dt, finished=[];
    while(left>0 && b.queue.length){
      const job=MACHINES[b.type].jobs.find(j=>j.id===b.queue[0]);
      if(!job){ b.queue.shift(); continue; }
      const need=job.secs-(b.jobT||0);
      if(left<need){ b.jobT=(b.jobT||0)+left; left=0; break; }
      left-=need; b.jobT=0; b.queue.shift();
      for(const [k,v] of Object.entries(job.out)){ b.out[k]=(b.out[k]||0)+v; S.stats[k]=(S.stats[k]||0)+v; }
      xp('smithing',5); finished.push(job.name);
    }
    if(finished.length){
      toast(`${MACHINES[b.type].name}: ${finished[finished.length-1]} done${finished.length>1?` (x${finished.length})`:''}`);
      if(panelMachine===b) openMachine(b);
      refreshHUD();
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
       <button data-craft="${r.id}" ${canAfford(r.in)?'':'disabled'}>Make</button>
       ${r.special?'':`<button data-craft5="${r.id}" ${canAfford(r.in)?'':'disabled'}>x5</button>`}</div>`).join('');
    body.innerHTML=`<h2>Pack</h2>
      <p class="mut">${weight().toFixed(1)} / ${capacity()} kg${S.cart.hitched?' (cart hitched)':''} ·
      pickaxe ${['','stone','copper','iron'][S.tools.pick]} · axe ${['','stone','copper','iron'][S.tools.axe]}</p>
      ${rows}<h3>MAKE</h3>${crafts}<h3>SKILLS — they grow by doing</h3>${skills}`;
  }
  else if(panelTab==='build'){
    const nearby=S.mode==='valley'
      ? S.built.filter(b=>Math.hypot(b.x-S.pos.x,b.z-S.pos.z)<9)
      : [];
    body.innerHTML=`<h2>Build</h2><p class="mut">Pick a piece, walk it into place, place. Walls and roofs snap to foundations. Green can build, red says why not.</p>`+
      Object.entries(PIECES).filter(([,p])=>!p.locked?.(S)).map(([id,p])=>
      `<div class="row"><div class="grow">${p.name}<small>${costHtml(p.cost)}${p.note?' — '+p.note:''}</small></div>
       <button data-build="${id}" ${canAfford(p.cost)?'':'disabled'}>Build</button></div>`).join('')+
      (nearby.length?`<h3>NEARBY — REMOVE FOR A FULL REFUND</h3>`+nearby.map(b=>
        `<div class="row"><div class="grow">${PIECES[b.type].name}
          <small>${Math.round(Math.hypot(b.x-S.pos.x,b.z-S.pos.z))} m away${b.queue?.length?` · ${b.queue.length} queued`:''}</small></div>
         <button data-remove="${b.id}">Remove</button></div>`).join(''):'');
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
      <button class="bigBtn" data-act="unstick">${S.mode==='cave'?'Back to the mine mouth':'Back to camp (unstick me)'}</button>
      <button class="bigBtn" data-act="reset">New game (erases this valley)</button>
      <p class="mut">PC: WASD move · drag mouse to look · E use · B build · R rotate · Shift run<br>
      Phone: left thumb anywhere moves, push right out to sprint · drag right side to look · hold the big button to keep working.</p>`;
  }
  wirePanel(body);
}
function renderMachine(body,b){
  const m=MACHINES[b.type];
  const jobs=m.jobs.map(j=>`<div class="row"><div class="grow">${j.name}
    <small>${costHtml(j.in)} → ${fmtCost(j.out,ITEMS)} · ${j.secs}s</small></div>
    <button data-queue="${j.id}" ${canAfford(j.in)?'':'disabled'}>Queue</button>
    <button data-queue5="${j.id}" ${canAfford(j.in)?'':'disabled'}>x5</button></div>`).join('');
  const bench=b.type==='forge' ? `<h3>AT THE ANVIL</h3>`+RECIPES.filter(r=>r.where==='forge').map(r=>{
      const [,tool,lvl]=r.special.split(':');
      const owned=S.tools[tool]>=+lvl;
      return `<div class="row"><div class="grow">${r.name}<small>${costHtml(r.in)} — fewer hits, same valley</small></div>
        <button data-craft="${r.id}" ${canAfford(r.in)&&!owned?'':'disabled'}>${owned?'Owned':'Forge'}</button></div>`; }).join('') : '';
  const out=Object.entries(b.out||{}).filter(([,v])=>v>0);
  const current=b.queue?.length ? m.jobs.find(j=>j.id===b.queue[0]) : null;
  body.innerHTML=`<h2>${m.name}</h2>
    <p class="mut">${current?`Working: ${current.name}, ${b.queue.length} in line. Walk away, it keeps going.`:'Idle. Queue a job and walk away — it works without you.'}</p>
    ${current?`<div class="bar"><i style="width:${clamp((b.jobT||0)/current.secs*100,0,100)}%"></i></div>`:''}
    ${jobs}
    ${b.queue?.length?`<button class="bigBtn" data-act="cancelQueue">Cancel queue (materials back)</button>`:''}
    ${out.length?`<div class="row"><div class="grow">Ready: ${out.map(([k,v])=>`${v} ${ITEMS[k].name}`).join(', ')}</div>
      <button data-act="collect">Collect</button></div>`:''}${bench}`;
  wirePanel(body);
}
function renderChest(body,b){
  const stored=Object.entries(b.store||{}).filter(([,v])=>v>0);
  const carried=Object.keys(ITEMS).filter(k=>count(k)>0);
  body.innerHTML=`<h2>Storage chest</h2>
    <p class="mut">Pack ${weight().toFixed(1)} / ${capacity()} kg. Taking stops at a full pack.</p>
    <h3>IN THE CHEST</h3>`+
    (stored.length?stored.map(([k,v])=>
      `<div class="row"><div class="grow">${ITEMS[k].name}<small>${v} stored</small></div>
       <button data-take="${k}">Take</button></div>`).join(''):'<p class="mut">Empty.</p>')+
    `<h3>IN YOUR PACK</h3>`+
    (carried.length?carried.map(k=>
      `<div class="row"><div class="grow">${ITEMS[k].name}<small>${count(k)} carried</small></div>
       <button data-deposit="${k}">Store</button></div>`).join(''):'<p class="mut">Nothing carried.</p>')+
    `<button class="bigBtn" data-act="deposit">Store everything</button>`;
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
  body.querySelectorAll('[data-craft5]').forEach(b=>b.onclick=()=>{
    for(let i=0;i<5;i++){ const r=RECIPES.find(x=>x.id===b.dataset.craft5);
      if(!r||!canAfford(r.in)) break; craft(r.id); } });
  body.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{
    removePiece(+b.dataset.remove); renderPanel(); });
  body.querySelectorAll('[data-deposit]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.deposit;
    panelChest.store[k]=(panelChest.store[k]||0)+count(k); S.inv[k]=0;
    save(); renderPanel(); refreshHUD(); });
  body.querySelectorAll('[data-take]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.take, room=Math.max(0,hardCapacity()-weight());
    const n=Math.min(panelChest.store[k]||0, Math.floor(room/(ITEMS[k].kg||1)));
    if(n<=0){ toast('Pack full.'); return; }
    S.inv[k]=count(k)+n; panelChest.store[k]-=n;
    save(); renderPanel(); refreshHUD(); });
  body.querySelectorAll('[data-build]').forEach(b=>b.onclick=()=>startBuild(b.dataset.build));
  const queueJobs=(id,n)=>{
    const j=MACHINES[panelMachine.type].jobs.find(x=>x.id===id); let made=0;
    while(made<n && canAfford(j.in)){ pay(j.in);
      panelMachine.queue=panelMachine.queue||[]; panelMachine.queue.push(j.id); made++; }
    if(made) thunk(90,.12); save(); renderPanel(); };
  body.querySelectorAll('[data-queue]').forEach(b=>b.onclick=()=>queueJobs(b.dataset.queue,1));
  body.querySelectorAll('[data-queue5]').forEach(b=>b.onclick=()=>queueJobs(b.dataset.queue5,5));
  body.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>{
    const a=b.dataset.act;
    if(a==='collect'){ for(const [k,v] of Object.entries(panelMachine.out)) if(v>0) S.inv[k]=count(k)+v;
      panelMachine.out={}; }
    if(a==='deposit'){ for(const k of Object.keys(S.inv)){ if(count(k)>0){ panelChest.store[k]=(panelChest.store[k]||0)+count(k); S.inv[k]=0; } } }
    if(a==='cancelQueue'){
      for(const id of panelMachine.queue||[]){ const j=MACHINES[panelMachine.type].jobs.find(x=>x.id===id);
        if(j) for(const [k,v] of Object.entries(j.in)) S.inv[k]=count(k)+v; }
      panelMachine.queue=[]; panelMachine.jobT=0; }
    if(a==='unstick'){
      if(S.mode==='cave'){ const e=caveToWorld(CAVE.entry.x,CAVE.entry.z); S.pos={x:e.x,z:e.z-1.5}; }
      else S.pos={x:CAMP.x,z:CAMP.z+5};
      closePanel(); save(); refreshHUD(); return; }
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
  let place='';
  if(S.mode==='cave'){
    // depth plus the hum: enough to navigate by, no map screen needed
    const cell=worldToCave(S.pos.x,S.pos.z);
    const depth=Math.max(0,(CAVE.entry.z-cell.z)*CAVE.CELL);
    let nearest=1e9;
    for(const [k,v] of Object.entries(veins)){
      if(v!=='skyCrystal'||dugSet.has(k)) continue;
      const [x,z]=k.split(',').map(Number), w=caveToWorld(x,z);
      nearest=Math.min(nearest,Math.hypot(S.pos.x-w.x,S.pos.z-w.z));
    }
    const hum=nearest<7?'hum: loud':nearest<16?'hum: strong':nearest<30?'hum: faint':'hum: distant';
    place=` · ${depth} m in · ${hum}`;
  }
  $('status').textContent =
    `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')} · ${weight().toFixed(0)}/${capacity()} kg` +
    (weight()>capacity()?' · heavy':'') + place;
}
const skyDay=new T.Color(0x98a49c), skyDusk=new T.Color(0xc08a64),
      skyNight=new T.Color(0x141824), skyTmp=new T.Color();
function updateSky(){
  if (S.mode==='cave'){ hemi.intensity=.52; sun.intensity=0;
    lantern.intensity=S.flags.attuned?3.4:count('torch')>0?3.0:2.5; return; }
  const t=S.time, day=smooth(5.6,8,t)*(1-smooth(18.4,20.6,t));
  const dusk=clamp(1-Math.abs(t-19.2)/1.8,0,1)+clamp(1-Math.abs(t-6.6)/1.6,0,1);
  skyTmp.copy(skyNight).lerp(skyDay,day).lerp(skyDusk,clamp(dusk,0,1)*.55);
  scene.background.copy(skyTmp); scene.fog.color.copy(skyTmp);
  const a=(t-6)/12*Math.PI;
  sun.position.set(S.pos.x+Math.cos(a)*90, Math.sin(a)*85+6, S.pos.z+38);
  sun.target.position.set(S.pos.x,0,S.pos.z);
  sun.intensity=.08+day*.78; sun.color.setHSL(.09,.55,.62+day*.14);
  hemi.intensity=.22+day*.4;
  lantern.intensity = day<.35 ? (S.flags.attuned?1.7:1.15) : 0;
  fireLights.forEach((l,i)=>l.intensity=(day<.6?1.2:.55)+Math.sin(performance.now()*.011+i*2)*.18);
}

// ---------------- main loop ----------------
let last=performance.now(), hudT=0, regrowT=0;
function frame(now){
  requestAnimationFrame(frame);
  const dt=Math.min(.05,(now-last)/1000); last=now;
  if (started){
    S.playSecs+=dt;
    move(dt); tickMachines(dt);
    regrowT-=dt; if(regrowT<=0){ regrowT=1; tickRegrow(); }
    S.time=(S.time+dt/50)%24;            // a day in twenty real minutes
    swingCd-=dt; swingT=Math.max(0,swingT-dt*3.2);
    target = buildMode ? null : findTarget();
    // hold to keep working: harvesting and digging only, never menus/doors
    if((actionHeld||keys['e']) && swingCd<=0 && target &&
       ['tree','node','dig'].includes(target.kind)){
      doAction(); target = buildMode ? null : findTarget();
    }
    const ab=$('actionBtn');
    if (target){ ab.style.display='block';
      if(ab.textContent!==target.label) ab.textContent=target.label; }
    else ab.style.display='none';
    targetRing.visible=!!target;
    if(target){ targetRing.position.set(target.x,
        (S.mode==='cave'?0:terrainH(target.x,target.z))+.09, target.z);
      const pulse=1+Math.sin(now*.006)*.08; targetRing.scale.set(pulse,pulse,1); }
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
    if (m.userData.crystal){ m.userData.crystal.rotation.y+=dt*.8;
      m.userData.crystal.position.y=3.5+Math.sin(now*.0014)*.12; }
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
  capacity, hardCapacity, weight, remove:removePiece, tickRegrow,
  objective:()=>OBJECTIVES[S.objective],
  ghost:()=>buildMode?{type:buildMode,...ghostPos,rot:ghostRot,valid:ghostValid,reason:ghostReason}:null,
  updateGhost, cancelBuild,
  joy:()=>({...joyVec,id:joyId}),
  cameraState:()=>({yaw:camYaw,pitch:camPitch}),
  migrate, toolDamage,
  machine(id){ openMachine(S.built.find(b=>b.id===id)); },
  chest(id){ openChest(S.built.find(b=>b.id===id)); },
  closePanel,
};
