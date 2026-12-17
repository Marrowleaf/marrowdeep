#!/usr/bin/env python3
"""Headless playtest: drives the real game through window.__MD hooks,
checks console errors, and screenshots phone + desktop.
Run: ~/workspace/tools/pw-venv/bin/python tests/playtest.py
"""
import functools, http.server, json, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
# The sandboxed Chromium has no network at all, not even localhost,
# so tests load the game from file:// with file access allowed.
URL = (ROOT / "index.html").as_uri()

fails, errors = [], []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  {detail}" if detail else ""))
    if not ok: fails.append(name)

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path="/opt/hatch/bin/hatch-chromium-sandbox",
        args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
              "--use-gl=swiftshader", "--enable-unsafe-swiftshader",
              "--allow-file-access-from-files"])
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.wait_for_function("window.__MD !== undefined", timeout=60000)
    page.wait_for_timeout(900)
    page.screenshot(path=str(ROOT / "screenshots/title-desktop.png"))
    ev = page.evaluate

    ev("__MD.start()")
    # chop a real tree through targeting + action
    r = ev("""() => { const t=__MD.trees.find(t=>t.hp>0);
        __MD.teleport(t.x+1.6,t.z+1.6); const before=__MD.state.inv.wood||0;
        let kinds=[]; for(let i=0;i<6;i++) kinds.push(__MD.act());
        return {before, after:__MD.state.inv.wood||0, felled:__MD.state.felled.length, kinds}; }""")
    check("chop tree", r["after"] > r["before"] and r["felled"] >= 1, json.dumps(r))

    # mine copper node
    r = ev("""() => { let hit=0;
        outer: for (const n of __MD.nodes.filter(n=>n.kind==='copperOre'&&n.hp>0))
          for (let a=0;a<8;a++){ const x=n.x+Math.cos(a)*1.7, z=n.z+Math.sin(a)*1.7;
            __MD.teleport(x,z); const t=__MD.target();
            if (t && t.kind==='node' && t.n===n){ for(let i=0;i<6;i++) __MD.act(); hit=1; break outer; } }
        return {hit, copper:__MD.state.inv.copperOre||0, xp:__MD.state.skills.mining}; }""")
    check("mine copper + skill xp", r["copper"] >= 3 and r["xp"] > 0, json.dumps(r))

    # build campfire + forge, queue smelt, tick machine time, collect
    r = ev("""() => { __MD.give('wood',40); __MD.give('stone',30); __MD.give('coal',10);
        __MD.give('copperOre',6); __MD.teleport(2,21);
        const fire=__MD.place('campfire',2,17,0,false);
        const forge=__MD.place('forge',7,17,0,false);
        const q=__MD.queue(forge,'smeltCopper'); __MD.tick(9); __MD.collect(forge);
        return {fire,forge,q,bar:__MD.state.inv.copperBar||0}; }""")
    check("campfire/forge/queue/smelt/collect", bool(r["fire"] and r["forge"] and r["q"] and r["bar"] >= 1), json.dumps(r))

    # waterwheel saw automation by the river
    r = ev("""() => { const id=__MD.place('sawmill',-13,20,0,true);
        const q=__MD.queue(id,'sawPlanks'); __MD.tick(5); __MD.collect(id);
        return {q, planks:__MD.state.inv.planks||0}; }""")
    check("waterwheel saw makes planks", r["q"] and r["planks"] >= 4, json.dumps(r))

    # shelter: foundation, walls, door, roof + chest + cart
    r = ev("""() => { __MD.give('planks',60); __MD.give('wood',30);
        __MD.place('foundation',12,20,0,false);
        __MD.place('wall',12,18,0,false); __MD.place('wall',10,20,Math.PI/2,false);
        __MD.place('wall',14,20,Math.PI/2,false); __MD.place('doorWall',12,22,0,false);
        __MD.place('roof',12,20,0,false); __MD.place('chest',5,20,0,false);
        __MD.place('lantern',8,21,0,true);
        __MD.craft('cart');
        return {built:__MD.state.built.map(b=>b.type), cart:__MD.state.cart.exists,
                buildingXp:__MD.state.skills.building}; }""")
    check("shelter+chest+cart", r["cart"] and "roof" in r["built"] and "doorWall" in r["built"], json.dumps(r))

    # wall collision: walk north into the house wall from inside
    r = ev("""() => { __MD.state.inv={}; __MD.teleport(12,20); __MD.camera(0,.5); return __MD.state.pos; }""")
    page.keyboard.down("w"); page.wait_for_timeout(3200); page.keyboard.up("w")
    pos = ev("__MD.state.pos")
    check("wall is solid", pos["z"] > 18.2, json.dumps(pos))

    # desktop screenshot of camp + house
    ev("__MD.teleport(6,27); __MD.camera(.12,.4); __MD.setTime(10.5); __MD.state.heading=0")
    page.wait_for_timeout(700)
    page.screenshot(path=str(ROOT / "screenshots/valley-desktop.png"))

    # cave: enter, dig north through veins
    r = ev("""() => { __MD.state.inv={torch:2,support:3}; __MD.enterCave(); const before=__MD.dug().length;
        __MD.teleport(0,8); __MD.state.heading=0;
        let kinds=[]; for(let i=0;i<14;i++){ kinds.push(__MD.act());
          __MD.state.pos.z-=0.4; }
        return {before, after:__MD.dug().length, mode:__MD.state.mode,
                inv:__MD.state.inv, kinds:kinds.slice(0,5)}; }""")
    check("cave dig", r["after"] > r["before"], json.dumps(r))
    ev("__MD.teleport(0,13.5); __MD.state.heading=0; __MD.camera(.15,.66)")
    page.wait_for_timeout(800)
    page.screenshot(path=str(ROOT / "screenshots/cave-desktop.png"))
    ev("__MD.leaveCave()")
    check("leave cave", ev("__MD.state.mode") == "valley")

    # save / reload persistence
    ev("__MD.save()")
    before = ev("({built:__MD.state.built.length, dug:__MD.dug().length, felled:__MD.state.felled.length, wood:__MD.state.inv.wood})")
    page.reload(); page.wait_for_function("window.__MD !== undefined", timeout=60000)
    after = ev("({built:__MD.state.built.length, dug:__MD.dug().length, felled:__MD.state.felled.length, wood:__MD.state.inv.wood})")
    check("save/reload", before == after, f"{before} -> {after}")

    # ---- gameplay update: queues, snap, refunds, regrowth, payoff ----
    ev("__MD.start()")
    r = ev("""() => { const f=__MD.state.built.find(b=>b.type==='forge');
        __MD.state.inv={copperOre:20,coal:10}; f.queue=[]; f.out={}; f.jobT=0;
        __MD.machine(f.id);
        document.querySelector('[data-queue5="smeltCopper"]').click();
        const queued=f.queue.length; __MD.tick(13);
        const mid={queue:f.queue.length,out:f.out.copperBar||0,jobT:f.jobT};
        __MD.machine(f.id);
        document.querySelector('[data-act="cancelQueue"]').click();
        __MD.closePanel();
        return {queued,mid,inv:__MD.state.inv,queue:f.queue.length}; }""")
    check("queue x5, leftover time, cancel refund",
          r["queued"] == 5 and r["mid"] == {"queue":3,"out":2,"jobT":1}
          and r["queue"] == 0 and r["inv"]["copperOre"] == 16 and r["inv"]["coal"] == 8,
          json.dumps(r))

    r = ev("""() => { __MD.state.inv={planks:20,wood:10};
        __MD.teleport(12,26); __MD.camera(0,.6); __MD.startBuild('wall'); __MD.updateGhost();
        const wall=__MD.ghost(); __MD.cancelBuild();
        __MD.startBuild('roof'); __MD.updateGhost(); const roof=__MD.ghost(); __MD.cancelBuild();
        return {wall,roof}; }""")
    check("walls snap to foundation edge, roof to centre",
          r["wall"]["x"] == 12 and r["wall"]["z"] == 22 and r["wall"]["valid"] is False
          and "already" in r["wall"]["reason"]
          and r["roof"]["x"] == 12 and r["roof"]["z"] == 20, json.dumps(r))

    r = ev("""() => { __MD.state.inv={planks:6};
        const id=__MD.place('chest',0,32,0,false); const paid=__MD.state.inv.planks;
        __MD.remove(id);
        const chest=__MD.state.built.find(b=>b.type==='chest');
        __MD.state.inv={wood:10,stone:5}; chest.store={}; __MD.chest(chest.id);
        document.querySelector('[data-deposit="wood"]').click();
        const stored={...chest.store};
        document.querySelector('[data-take="wood"]').click();
        __MD.closePanel();
        return {paid,stored,inv:__MD.state.inv,store:chest.store}; }""")
    check("remove refunds in full, chest per item",
          r["paid"] == 0 and r["stored"].get("wood") == 10
          and r["inv"].get("wood") == 10 and r["inv"].get("stone") == 5, json.dumps(r))

    r = ev("""() => { const t=__MD.trees[__MD.state.felled[0]];
        __MD.state.regrow.trees[t.id]=0;
        __MD.teleport(t.x>0?-70:70,t.z>0?-70:70); __MD.tickRegrow();
        const stone=[0,0,0], iron=[0,0,0];
        __MD.state.tools.pick=1; stone[1]=__MD.toolDamage('pick','mining');
        __MD.state.tools.pick=3; iron[1]=__MD.toolDamage('pick','mining');
        __MD.state.tools.pick=2;
        return {hp:t.hp,felled:__MD.state.felled.length,stoneDmg:stone[1],ironDmg:iron[1]}; }""")
    check("valley regrows, tool tiers matter",
          r["hp"] == 4 and r["ironDmg"] > r["stoneDmg"] * 2, json.dumps(r))

    r = ev("""() => { const t=__MD.trees.find(t=>t.hp>0);
        __MD.teleport(t.x,t.z+1.9); __MD.state.heading=Math.PI;
        const away=__MD.target(); __MD.state.heading=0; const facing=__MD.target();
        return {awayIsTree:!!away&&away.t===t, facingKind:facing&&facing.kind,
                label:facing&&facing.label}; }""")
    check("targeting follows facing, shows hits",
          r["awayIsTree"] is False and r["facingKind"] == "tree" and "hit" in r["label"],
          json.dumps(r))

    # full pack deep in the cave: digging still works, unstick returns you
    r = ev("""() => { __MD.state.inv={stone:200}; __MD.enterCave();
        const before=__MD.dug().length;
        __MD.teleport(0,6); __MD.state.heading=0;
        for(let i=0;i<12;i++){ __MD.act(); __MD.state.pos.z-=0.3; }
        const dug=__MD.dug().length;
        __MD.panel('save');
        document.querySelector('[data-act="unstick"]').click();
        return {before,dug,pos:__MD.state.pos,stone:__MD.state.inv.stone}; }""")
    check("full pack cannot trap you in cave",
          r["dug"] > r["before"] and r["pos"]["z"] > 20, json.dumps(r))
    ev("__MD.leaveCave()")

    # crystal payoff: attune at the stones, lift frame unlocks and builds
    r = ev("""() => { __MD.state.inv={skyCrystal:1,planks:20,ironBar:4};
        __MD.state.objective=12; __MD.state.cart.hitched=false;
        const capBefore=__MD.capacity();
        __MD.teleport(-38,-12.5); __MD.state.heading=0;
        const label=__MD.target()&&__MD.target().label; __MD.act();
        const attuned=__MD.state.flags.attuned, capAfter=__MD.capacity();
        const id=__MD.place('liftFrame',-30,-10,0,false);
        return {label,attuned,capBefore,capAfter,id,
                crystal:__MD.state.inv.skyCrystal,objective:__MD.objective().id,
                journal:__MD.state.journal.includes('skyward')}; }""")
    check("crystal attunes, +15kg, lift frame built",
          r["label"] == "ATTUNE CRYSTAL" and r["attuned"]
          and r["capAfter"] == r["capBefore"] + 15 and bool(r["id"])
          and r["crystal"] == 0 and r["objective"] == "free" and r["journal"],
          json.dumps(r))
    ev("__MD.save()")

    # phone portrait, busy state: HUD, objective, action button, joystick
    phone = browser.new_context(viewport={"width": 390, "height": 844},
                                device_scale_factor=2, has_touch=True, is_mobile=True)
    pp = phone.new_page()
    pp.on("console", lambda m: errors.append("phone: "+m.text) if m.type == "error" else None)
    pp.on("pageerror", lambda e: errors.append("phone: "+str(e)))
    pp.goto(URL); pp.wait_for_function("window.__MD !== undefined", timeout=60000)
    pp.evaluate("""() => { localStorage.setItem('marrowdeep-save-v1', %s); }""" % json.dumps(ev("localStorage.getItem('marrowdeep-save-v1')")))
    pp.reload(); pp.wait_for_function("window.__MD !== undefined", timeout=60000)
    pp.evaluate("__MD.start(); __MD.teleport(6,26); __MD.camera(0,.4); __MD.setTime(17.6); __MD.state.heading=0; __MD.state.inv={}")
    # real touch pointers: floating joystick left (full tilt = sprint),
    # camera drag right at the same time, tracked separately
    r = pp.evaluate("""() => { const c=document.getElementById('game');
        const send=(type,id,x,y)=>c.dispatchEvent(new PointerEvent(type,
          {pointerId:id,pointerType:'touch',clientX:x,clientY:y,bubbles:true}));
        window.__send=send; const before={...__MD.state.pos};
        send('pointerdown',11,100,600); send('pointermove',11,100,540);
        const joy=__MD.joy();
        send('pointerdown',12,300,400); send('pointermove',12,345,400);
        return {before,joy,yaw:__MD.cameraState().yaw,joyStill:__MD.joy()}; }""")
    pp.wait_for_timeout(1400)
    r2 = pp.evaluate("""() => { const pos={...__MD.state.pos};
        __send('pointerup',11,100,540); __send('pointerup',12,345,400);
        return {pos,joy:__MD.joy()}; }""")
    check("floating joystick sprints, camera drag separate",
          r["joy"]["mag"] > .95 and r["joy"]["sprint"] > .95 and r["yaw"] != 0
          and r["joyStill"]["id"] == 11 and r2["pos"] != r["before"]
          and r2["joy"]["mag"] == 0, json.dumps({"r":r,"r2":r2}))

    # hold the big button to keep chopping
    r = pp.evaluate("""() => { const t=__MD.trees.find(t=>t.hp>0);
        __MD.state.inv={}; __MD.teleport(t.x,t.z+1.9); __MD.state.heading=0;
        __MD.camera(0,.4); return {x:t.x,z:t.z}; }""")
    pp.wait_for_timeout(600)
    pp.evaluate("""() => document.getElementById('actionBtn').dispatchEvent(
        new PointerEvent('pointerdown',{pointerId:21,pointerType:'touch',bubbles:true}))""")
    try:
        pp.wait_for_function("(__MD.state.inv.wood||0) >= 2", timeout=25000)
    except Exception:
        pass
    r = pp.evaluate("""() => { document.getElementById('actionBtn').dispatchEvent(
        new PointerEvent('pointerup',{pointerId:21,pointerType:'touch',bubbles:true}));
        return {wood:__MD.state.inv.wood||0}; }""")
    check("hold button keeps working", r["wood"] >= 2, json.dumps(r))

    pp.evaluate("__MD.teleport(6,26); __MD.camera(.1,.4); __MD.state.heading=0")
    pp.wait_for_timeout(900)
    pp.screenshot(path=str(ROOT / "screenshots/valley-phone.png"))
    pp.evaluate("__MD.panel('pack')"); pp.wait_for_timeout(350)
    pp.screenshot(path=str(ROOT / "screenshots/pack-phone.png"))
    pp.evaluate("__MD.panel('build')"); pp.wait_for_timeout(350)
    pp.screenshot(path=str(ROOT / "screenshots/build-phone.png"))
    # dusk/night + sky islands view
    ev("__MD.start(); __MD.teleport(-34,-8); __MD.camera(-.15,.18); __MD.setTime(19.1)")
    page.wait_for_timeout(700)
    page.screenshot(path=str(ROOT / "screenshots/stones-dusk-desktop.png"))
    # a genuine v1 pilot save still loads, remapped not reset
    old_ctx = browser.new_context(viewport={"width": 390, "height": 844})
    op = old_ctx.new_page()
    op.on("console", lambda m: errors.append("oldsave: "+m.text) if m.type == "error" else None)
    op.on("pageerror", lambda e: errors.append("oldsave: "+str(e)))
    op.goto(URL); op.wait_for_function("window.__MD !== undefined", timeout=60000)
    dug = ev("__MD.dug()")
    v1 = {"v":1,"mode":"valley","pos":{"x":2,"z":21},"valleyPos":None,"heading":0,
          "time":10,"inv":{"wood":5,"skyCrystal":1},"storage":{},
          "stats":{"wood":20,"skyCrystal":1},"flags":{"stones":True,"cave":True},
          "journal":["start","crystal"],
          "skills":{"mining":40,"woodcutting":10,"building":8,"smithing":5},
          "tools":{"pick":2,"axe":1},"felled":[0],"nodeHp":{"0":0},
          "built":[{"id":1,"type":"campfire","x":2,"z":17,"rot":0,"queue":[],
                    "out":{},"store":{},"jobT":0}],
          "dug":dug,"caveHp":{},"objective":9,
          "cart":{"exists":False,"x":0,"z":0,"hitched":False},"nextId":2}
    op.evaluate("(v) => localStorage.setItem('marrowdeep-save-v1', JSON.stringify(v))", v1)
    op.reload(); op.wait_for_function("window.__MD !== undefined", timeout=60000)
    r = op.evaluate("""() => ({v:__MD.state.v,objective:__MD.objective().id,
        built:__MD.state.built.length,crystal:__MD.state.inv.skyCrystal,
        regrowTree:__MD.state.regrow.trees[0],regrowNode:__MD.state.regrow.nodes[0],
        supports:__MD.state.supports, dug:__MD.dug().length})""")
    check("v1 save loads and migrates",
          r["v"] == 2 and r["objective"] == "attune" and r["built"] == 1
          and r["crystal"] == 1 and r["regrowTree"] is not None
          and r["regrowNode"] is not None and r["dug"] == len(dug), json.dumps(r))

    browser.close()

check("no console errors", not errors, "; ".join(errors[:6]))
print("\n" + ("ALL PASS" if not fails else f"FAILURES: {fails}"))
sys.exit(1 if fails else 0)
