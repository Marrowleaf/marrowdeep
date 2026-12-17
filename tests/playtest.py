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

    # phone portrait, busy state: HUD, objective, action button, joystick
    phone = browser.new_context(viewport={"width": 390, "height": 844},
                                device_scale_factor=2, has_touch=True, is_mobile=True)
    pp = phone.new_page()
    pp.on("console", lambda m: errors.append("phone: "+m.text) if m.type == "error" else None)
    pp.on("pageerror", lambda e: errors.append("phone: "+str(e)))
    pp.goto(URL); pp.wait_for_function("window.__MD !== undefined", timeout=60000)
    pp.evaluate("""() => { localStorage.setItem('marrowdeep-save-v1', %s); }""" % json.dumps(ev("localStorage.getItem('marrowdeep-save-v1')")))
    pp.reload(); pp.wait_for_function("window.__MD !== undefined", timeout=60000)
    pp.evaluate("__MD.start(); __MD.teleport(6,26); __MD.camera(.1,.4); __MD.setTime(17.6); __MD.state.heading=0")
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
    browser.close()

check("no console errors", not errors, "; ".join(errors[:6]))
print("\n" + ("ALL PASS" if not fails else f"FAILURES: {fails}"))
sys.exit(1 if fails else 0)
