// Marrowdeep data. Everything production-shaped lives here as data, not code,
// so the next era (belts, drills, power, trains) is new rows in these tables
// plus a mover system, not a rewrite. A machine is: inputs -> time -> outputs.

export const ITEMS = {
  wood:      { name: 'Wood',        kg: 1.2 },
  planks:    { name: 'Planks',      kg: 0.7 },
  stone:     { name: 'Stone',       kg: 2.0 },
  coal:      { name: 'Coal',        kg: 1.0 },
  copperOre: { name: 'Copper ore',  kg: 2.2 },
  ironOre:   { name: 'Iron ore',    kg: 2.6 },
  copperBar: { name: 'Copper bar',  kg: 1.4 },
  ironBar:   { name: 'Iron bar',    kg: 1.8 },
  torch:     { name: 'Torch',       kg: 0.3 },
  support:   { name: 'Mine support',kg: 2.5 },
  skyCrystal:{ name: 'Humming crystal', kg: 0.4 },
};

// Hand crafting (instant) and forge bench work.
export const RECIPES = [
  { id:'planks', where:'hand', name:'Split planks', in:{wood:1}, out:{planks:2}, note:'A saw does this twice as well.' },
  { id:'torch', where:'hand', name:'Torch', in:{wood:1, coal:1}, out:{torch:2} },
  { id:'support', where:'hand', name:'Mine support', in:{wood:2}, out:{support:1}, note:'Timber for dug tunnels.' },
  { id:'cart', where:'hand', name:'Hand cart', in:{planks:6, wood:4}, out:{}, special:'cart', note:'Carries 70 kg more while hitched.' },
  { id:'copperPick', where:'forge', name:'Copper pickaxe', in:{copperBar:3, wood:2}, out:{}, special:'tool:pick:2' },
  { id:'ironPick', where:'forge', name:'Iron pickaxe', in:{ironBar:3, wood:2}, out:{}, special:'tool:pick:3' },
  { id:'copperAxe', where:'forge', name:'Copper axe', in:{copperBar:2, wood:2}, out:{}, special:'tool:axe:2' },
  { id:'ironAxe', where:'forge', name:'Iron axe', in:{ironBar:2, wood:2}, out:{}, special:'tool:axe:3' },
];

// Machines: queue a job, it runs over time, collect the output.
// This is the seed of the factory game: later, belts feed these same jobs.
export const MACHINES = {
  campfire: { name:'Campfire', jobs:[
    { id:'charcoal', name:'Burn charcoal', in:{wood:2}, out:{coal:2}, secs:5 },
  ]},
  forge: { name:'Forge', jobs:[
    { id:'smeltCopper', name:'Smelt copper', in:{copperOre:2, coal:1}, out:{copperBar:1}, secs:6 },
    { id:'smeltIron', name:'Smelt iron', in:{ironOre:2, coal:2}, out:{ironBar:1}, secs:9 },
  ]},
  sawmill: { name:'Waterwheel saw', jobs:[
    { id:'sawPlanks', name:'Saw planks', in:{wood:1}, out:{planks:4}, secs:3 },
  ]},
};

// Modular building pieces. snap = grid size in metres.
export const PIECES = {
  campfire:  { name:'Campfire',       cost:{wood:4, stone:3},        snap:1, machine:true },
  forge:     { name:'Forge',          cost:{stone:8, coal:2},       snap:1, machine:true },
  chest:     { name:'Storage chest',  cost:{planks:6},               snap:1 },
  sawmill:   { name:'Waterwheel saw', cost:{wood:8, planks:4, stone:4}, snap:1, machine:true, nearRiver:true,
               note:'Must sit by the river. The wheel does the work.' },
  foundation:{ name:'Foundation',     cost:{wood:4},                 snap:4 },
  wall:      { name:'Wall',           cost:{planks:4},               snap:2 },
  doorWall:  { name:'Wall with door', cost:{planks:5},               snap:2 },
  roof:      { name:'Roof',           cost:{planks:6, wood:2},       snap:4 },
  lantern:   { name:'Lantern post',   cost:{wood:2, torch:1},        snap:1 },
  // Unlocked by attuning the crystal. This is the bridge to the airship
  // era, deliberately not the airship itself yet.
  liftFrame: { name:'Crystal lift frame', cost:{planks:16, ironBar:4, skyCrystal:1}, snap:2,
               locked:s=>!s.flags.attuned, note:'Timber and iron around the humming crystal.' },
};

export const SKILLS = { mining:'Mining', woodcutting:'Woodcutting', building:'Building', smithing:'Smithing' };

// A light thread to pull, not a quest log full of chores.
export const OBJECTIVES = [
  { id:'wood',    text:'Chop wood — hold the big button',    done:s => (s.stats.wood||0) >= 6 },
  { id:'fire',    text:'Build a campfire (MENU → Build)',    done:s => s.built.some(b=>b.type==='campfire') },
  { id:'stone',   text:'Mine stone and coal',                done:s => (s.stats.stone||0) >= 8 && (s.stats.coal||0) >= 2 },
  { id:'forge',   text:'Build a forge',                      done:s => s.built.some(b=>b.type==='forge') },
  { id:'copper',  text:'Mine copper and smelt a bar',        done:s => (s.stats.copperBar||0) >= 1 },
  { id:'pick',    text:'Forge a copper pickaxe',             done:s => s.tools.pick >= 2 },
  { id:'shelter', text:'Raise a shelter: foundation, walls, roof', done:s => s.built.some(b=>b.type==='roof') },
  { id:'saw',     text:'Put a waterwheel saw on the river',  done:s => s.built.some(b=>b.type==='sawmill') },
  { id:'cart',    text:'Make a hand cart (MENU → Pack)',     done:s => !!s.cart.exists },
  { id:'stones',  text:'See the standing stones in the west', done:s => !!s.flags.stones },
  { id:'cave',    text:'Enter the old mine, north-east',     done:s => !!s.flags.cave },
  { id:'crystal', text:'Dig deep. Follow the hum',           done:s => (s.inv.skyCrystal||0) >= 1 || (s.stats.skyCrystal||0) >= 1 },
  { id:'attune',  text:'Take the crystal to the standing stones', done:s => !!s.flags.attuned },
  { id:'lift',    text:'Build the crystal lift frame',       done:s => s.built.some(b=>b.type==='liftFrame') },
  { id:'free',    text:'Frame ready. The sky is next.',      done:() => false },
];

export const JOURNAL = [
  { id:'start', title:'Day one', text:'The cart broke a wheel at the ford and the valley looked like it wanted keeping. Timber, stone, a river that runs all year. Someone mined here before. Someone left in a hurry.' },
  { id:'stones', title:'The standing stones', text:'Seven stones, older than the mine, older than the tower. Put a hand on the middle one and there is a hum in your teeth, like a bell heard through earth. On a clear evening you can see land hanging in the sky to the north. Land. Hanging.' },
  { id:'tower', title:'The broken tower', text:'A watchtower with no road to it and no village under it. Whoever built it was watching the sky, not the valley. The stairs face up and stop.' },
  { id:'cave', title:'The old mine', text:'Good timbering for twenty paces, then picks dropped where they stood. The veins run richer the deeper you dig. So does the hum.' },
  { id:'crystal', title:'The humming crystal', text:'It is warm. It is lighter than it should be, and when I let go of it over the forge it fell slowly, like it was thinking about it. If a stone can half-fly, a boat hung under enough of them could fly properly. First the sky islands. Then we will see.' },
  { id:'skyward', title:'It answers', text:'At the stones the crystal settled into a steady note and my pack felt lighter in my hands. It wants a frame around it — timber, iron, and room to rise. Not a boat yet. The first honest piece of one.' },
];
