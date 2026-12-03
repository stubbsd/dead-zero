"use strict";
(() => {
  // src/game/deadZero.ts
  var SAVE_KEY = "dead-zero-record";
  var MAG = 5;
  var WORLD_FALLBACK_W = 1792;
  var WORLD_FALLBACK_H = 1008;
  var KIND = {
    shambler: { hp: 100, speed: 0.0245, cell: 470, stride: 0.0425, dmg: 8, label: "shambler" },
    runner: { hp: 80, speed: 0.0454, cell: 450, stride: 0.039, dmg: 14, label: "runner" },
    brute: { hp: 200, speed: 0.0166, cell: 540, stride: 0.035, dmg: 22, label: "brute" }
  };
  var WALK_FRAMES = 8;
  var WALK_COLS = 4;
  var ATTACK_CADENCE = 1.1;
  var LANE_SPREAD = 0.62;
  var ZONE_CELL = 96;
  var ZONE = { 1: "head", 2: "torso", 3: "arm", 4: "leg" };
  var TORSO_DMG = { shambler: 60, runner: 50, brute: 100 };
  var LIMB_DMG = { shambler: 35, runner: 35, brute: 25 };
  var SWAY_IDLE = 4;
  var SWAY_HELD = 1;
  var SWAY_EXHAUST = 8;
  var SWAY_HURT = 2;
  var SHAKE_KILL = 3;
  var SHAKE_FIRE = 4;
  var SHAKE_HURT = 6;
  var RECOIL_KICK = 5.5;
  var RECOIL_RECOVER = 10;
  var WAVE_SPEED_RUNNER = 1.87e-3;
  var WAVE_SPEED_OTHER = 1.15e-3;
  var WAVE_DEPTH_SCALE = 0.0072;
  var ZOOM_WIDE = 1.6;
  var ZOOM_SCOPED = 3.8;
  var ZOOM_MIN = 1.4;
  var ZOOM_MAX = 5;
  var ZOOM_TRANSITION = 0.22;
  var SCOPED_SENS = 0.55;
  var BOLT_TIME = 0.85;
  var SHOT_FLIGHT = 0;
  var MUZZLE_TIME = 0.08;
  var BG_FILES = [
    "assets/street.jpg",
    "assets/street-rain.jpg",
    "assets/street-dawn.jpg",
    "assets/street-fire.jpg",
    "assets/street-ash.jpg"
  ];
  var BG_FADE = 0.9;
  var CRATE_CELL = 190;
  var BLAST_RADIUS = 180;
  var SHAKE_BLAST = 5;
  var CRATE_SCORE = 40;
  var RETICLE_SWITCH_LO = 2.3;
  var RETICLE_SWITCH_HI = 2.8;
  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function metersOf(depth) {
    return 36 + 444 * (1 - clamp(depth, 0, 1));
  }
  function loadImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  function readRecord() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return { bestScore: 0, bestWave: 0 };
      const parsed = JSON.parse(raw);
      return {
        bestScore: parsed.bestScore ?? 0,
        bestWave: parsed.bestWave ?? 0
      };
    } catch {
      return { bestScore: 0, bestWave: 0 };
    }
  }
  function mount(root2, options = {}) {
    const assetBase = options.assetBase ?? "./";
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root2.innerHTML = "";
    const style = document.createElement("style");
    style.textContent = CSS;
    const wrap = document.createElement("div");
    wrap.className = "dz";
    wrap.innerHTML = `
    <canvas class="dz-canvas" aria-label="Dead Zero sniper scope"></canvas>
    <div class="dz-top">
      <div class="dz-readout" id="dz-hp"></div>
      <div class="dz-readout dz-readout-mid" id="dz-range"></div>
      <div class="dz-readout" id="dz-wind"></div>
    </div>
    <div class="dz-banner" id="dz-banner"></div>
    <div class="dz-bottom">
      <div class="dz-ammo" id="dz-ammo"></div>
      <div class="dz-actions">
        <button type="button" id="dz-breath">Breath</button>
        <button type="button" id="dz-reload">Reload</button>
        <button type="button" id="dz-glass">Glass</button>
        <button type="button" class="dz-fire" id="dz-fire">Fire</button>
      </div>
    </div>
    <section class="dz-card" id="dz-card">
      <p class="dz-kicker">Nest Four \xB7 Quarantine</p>
      <h1>Dead Zero</h1>
      <p class="dz-lead">The street is already gone. You have a bolt gun, five in the magazine, and whatever is left in the cans.</p>
      <ul>
        <li>The red dot is where the round lands. Put it on the head.</li>
        <li>Head shots drop anything. Body shots take two. Arms and legs only slow them down.</li>
        <li>Shift steadies the glass. It does not last. R reloads. V or Glass steps the magnification. Scroll or pinch to adjust.</li>
      </ul>
      <button type="button" id="dz-start">Take the glass</button>
      <p class="dz-note">Grown-up. Drag the glass to look. Click or Fire to shoot. A and D look left and right.</p>
    </section>
  `;
    root2.append(style, wrap);
    const canvas = wrap.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { unmount() {
      } };
    }
    const hpEl = wrap.querySelector("#dz-hp");
    const rangeEl = wrap.querySelector("#dz-range");
    const windEl = wrap.querySelector("#dz-wind");
    const ammoEl = wrap.querySelector("#dz-ammo");
    const bannerEl = wrap.querySelector("#dz-banner");
    const card = wrap.querySelector("#dz-card");
    const startBtn = wrap.querySelector("#dz-start");
    const breathBtn = wrap.querySelector("#dz-breath");
    const reloadBtn = wrap.querySelector("#dz-reload");
    const glassBtn = wrap.querySelector("#dz-glass");
    const fireBtn = wrap.querySelector("#dz-fire");
    const keys = /* @__PURE__ */ new Set();
    let phase = "brief";
    let lookX = WORLD_FALLBACK_W / 2;
    let lookY = WORLD_FALLBACK_H * 0.62;
    let zoom = ZOOM_WIDE;
    let zoomTarget = ZOOM_WIDE;
    let zoomFrom = ZOOM_WIDE;
    let zoomBlend = 1;
    let breath = 1;
    let breathHeld = false;
    let gasp = 0;
    let swayT = 0;
    let worldW = WORLD_FALLBACK_W;
    let worldH = WORLD_FALLBACK_H;
    let hp = 100;
    let mag = MAG;
    let reserve = 30;
    let bolt = 0;
    let reload = 0;
    let score = 0;
    let streak = 0;
    let wave = 1;
    let queue = [];
    let spawnIn = 0;
    let clearIn = 0;
    let banner = "";
    let bannerT = 0;
    let shake = 0;
    let recoil = 0;
    let muzzle = 0;
    let lastHit = null;
    let hitstop = 0;
    let hurt = 0;
    let wind = 0;
    let windTarget = 0;
    let windIn = 2;
    let nextId = 1;
    let last = performance.now();
    let raf = 0;
    let alive = true;
    let dragging = false;
    let dragDist = 0;
    let pointerId = null;
    const pointers = /* @__PURE__ */ new Map();
    let pinching = false;
    let pinchStartDist = 0;
    let pinchStartZoom = ZOOM_WIDE;
    let cssW = 1;
    let cssH = 1;
    let reticleX = 0;
    let reticleY = 0;
    const zombies = [];
    const shots = [];
    const floaters = [];
    const glass = [];
    const puffs = [];
    const record = readRecord();
    const zones = { shambler: null, runner: null, brute: null };
    function readAlpha(img) {
      if (!img) return null;
      try {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(img, 0, 0);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        const alpha = new Uint8Array(c.width * c.height);
        for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
        return { w: c.width, h: c.height, alpha };
      } catch {
        return null;
      }
    }
    function readZones(img) {
      if (!img) return null;
      try {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(img, 0, 0);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        const ids = new Uint8Array(c.width * c.height);
        for (let i = 0; i < ids.length; i++) ids[i] = Math.round(data[i * 4] / 50);
        return { w: c.width, h: c.height, ids };
      } catch {
        return null;
      }
    }
    const crates = [];
    const blasts = [];
    let blastFlash = 0;
    let crateMask = null;
    const streets = [];
    let bgIndex = 0;
    let bgPrev = 0;
    let bgFade = 1;
    const art = {
      street: null,
      shambler: null,
      runner: null,
      brute: null,
      blood: null
    };
    void (async () => {
      const [street, shambler, runner, brute, blood, zShambler, zRunner, zBrute, rain, dawn, fireBg, ash, crateImg] = await Promise.all([
        loadImage(`${assetBase}assets/street.jpg`),
        loadImage(`${assetBase}assets/shambler-walk.png`),
        loadImage(`${assetBase}assets/runner-walk.png`),
        loadImage(`${assetBase}assets/brute-walk.png`),
        loadImage(`${assetBase}assets/blood.png`),
        loadImage(`${assetBase}assets/shambler-zones.png`),
        loadImage(`${assetBase}assets/runner-zones.png`),
        loadImage(`${assetBase}assets/brute-zones.png`),
        loadImage(`${assetBase}assets/street-rain.jpg`),
        loadImage(`${assetBase}assets/street-dawn.jpg`),
        loadImage(`${assetBase}assets/street-fire.jpg`),
        loadImage(`${assetBase}assets/street-ash.jpg`),
        loadImage(`${assetBase}assets/crate.png`)
      ]);
      if (!alive) return;
      zones.shambler = readZones(zShambler);
      zones.runner = readZones(zRunner);
      zones.brute = readZones(zBrute);
      art.street = street;
      streets.push(street, rain, dawn, fireBg, ash);
      art.crate = crateImg;
      crateMask = readAlpha(crateImg);
      art.shambler = shambler;
      art.runner = runner;
      art.brute = brute;
      art.blood = blood;
      if (street) {
        worldW = street.naturalWidth;
        worldH = street.naturalHeight;
        lookX = worldW / 2;
        lookY = worldH * 0.62;
      }
    })();
    const audio = makeAudio();
    function horizonY() {
      return worldH * 0.436;
    }
    function nearY() {
      return worldH * 0.975;
    }
    function place(depth, lane) {
      const d = clamp(depth, 0, 1);
      const y = horizonY() + (nearY() - horizonY()) * Math.pow(d, 0.92);
      const half = 20 + worldW * 0.34 * Math.pow(d, 1.12);
      const x = worldW / 2 + lane * half;
      const scale = 0.075 + 1.02 * Math.pow(d, 1.32);
      return { x, y, scale };
    }
    function depthAtY(y) {
      const span = nearY() - horizonY();
      const t = clamp((y - horizonY()) / span, 8e-4, 1);
      return clamp(Math.pow(t, 1 / 0.92), 0, 1);
    }
    function walkFrame(z) {
      return Math.floor(z.anim * WALK_FRAMES) % WALK_FRAMES;
    }
    function bodyOf(z) {
      const p = place(z.depth, z.lane);
      const cell = KIND[z.kind].cell * p.scale;
      const foot = 0.9;
      const top = 0.06;
      const bodyH = cell * (foot - top);
      const bodyW = cell * (z.kind === "runner" ? 0.36 : z.kind === "brute" ? 0.5 : 0.4);
      return {
        x: p.x - bodyW / 2,
        y: p.y - bodyH,
        w: bodyW,
        h: bodyH,
        feetX: p.x,
        feetY: p.y,
        cell
      };
    }
    function setBanner(text, time = 1.6) {
      banner = text;
      bannerT = time;
    }
    function save() {
      const bestScore = Math.max(record.bestScore, score);
      const bestWave = Math.max(record.bestWave, wave);
      record.bestScore = bestScore;
      record.bestWave = bestWave;
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({ bestScore, bestWave, version: 1 }));
      } catch {
      }
    }
    function queueFor(n) {
      const list = [];
      const shamblers = 4 + n;
      const runners = n >= 2 ? 1 + Math.floor((n - 2) / 2) : 0;
      const brutes = n >= 3 ? Math.floor(n / 3) : 0;
      for (let i = 0; i < shamblers; i++) list.push("shambler");
      for (let i = 0; i < runners; i++) list.push("runner");
      for (let i = 0; i < brutes; i++) list.push("brute");
      for (let i = list.length - 1; i > 1; i--) {
        const j = 1 + Math.floor(Math.random() * i);
        const tmp = list[i];
        list[i] = list[j];
        list[j] = tmp;
      }
      return list;
    }
    function backgroundForWave(n) {
      return (Math.max(1, n) - 1) % BG_FILES.length;
    }
    function setBackgroundForWave(n, instant = false) {
      const next = backgroundForWave(n);
      if (next === bgIndex) {
        if (instant) {
          bgPrev = next;
          bgFade = 1;
        }
        return;
      }
      bgPrev = bgIndex;
      bgIndex = next;
      bgFade = instant || reduceMotion ? 1 : 0;
    }
    function crateCountFor(n) {
      if (n < 2) return 0;
      if (n < 5) return 1;
      if (n < 8) return 2;
      return 3;
    }
    function spawnCrates(n) {
      crates.length = 0;
      const count = crateCountFor(n);
      const lanes = [];
      for (let i = 0; i < count; i++) {
        let lane = (Math.random() * 2 - 1) * 0.48;
        for (let attempt = 0; attempt < 8; attempt++) {
          if (lanes.every((other) => Math.abs(other - lane) > 0.26)) break;
          lane = (Math.random() * 2 - 1) * 0.48;
        }
        lanes.push(lane);
        crates.push({
          depth: 0.34 + Math.random() * 0.3,
          lane,
          alive: true
        });
      }
    }
    function crateBox(c) {
      const p = place(c.depth, c.lane);
      const cell = CRATE_CELL * p.scale;
      const aspect = art.crate ? art.crate.naturalHeight / art.crate.naturalWidth : 0.93;
      const w = cell;
      const h = cell * aspect;
      return { x: p.x - w / 2, y: p.y - h, w, h, feetX: p.x, feetY: p.y, cell };
    }
    function crateHit(c, wx, wy) {
      if (!c.alive) return false;
      const box = crateBox(c);
      const u = (wx - box.x) / box.w;
      const v = (wy - box.y) / box.h;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
      if (!crateMask) return true;
      const x = Math.min(crateMask.w - 1, Math.floor(u * crateMask.w));
      const y = Math.min(crateMask.h - 1, Math.floor(v * crateMask.h));
      return crateMask.alpha[y * crateMask.w + x] > 80;
    }
    function detonate(c) {
      if (!c.alive) return;
      c.alive = false;
      const box = crateBox(c);
      const cx = box.feetX;
      const cy = box.feetY - box.h * 0.45;
      blasts.push({ x: cx, y: cy, t: 0, life: 1.05 });
      blastFlash = 0.42;
      shake = Math.max(shake, reduceMotion ? 0 : SHAKE_BLAST);
      audio.boom();
      let killed = 0;
      for (const z of zombies) {
        if (z.state === "dead") continue;
        const zb = bodyOf(z);
        const zx = zb.x + zb.w / 2;
        const zy = zb.y + zb.h * 0.55;
        if (Math.hypot(zx - cx, zy - cy) <= BLAST_RADIUS) {
          z.hp = 0;
          z.state = "dead";
          z.deadT = 0;
          killed++;
          score += 60;
          toast(zb.feetX, zb.y, "BLAST  60", "brass");
        }
      }
      score += CRATE_SCORE;
      toast(cx, box.y, `CRATE  ${CRATE_SCORE}`, "brass");
      save();
    }
    function beginWave(n, fresh = false) {
      wave = n;
      setBackgroundForWave(n, fresh);
      spawnCrates(n);
      blasts.length = 0;
      blastFlash = 0;
      queue = queueFor(n);
      spawnIn = fresh ? 0.4 : 1.15;
      clearIn = 0;
      setBanner(n === 1 ? "They are in the street." : `Wave ${n}`, 1.8);
    }
    function spawnOne() {
      const kind = queue.shift();
      if (!kind) return;
      const spec = KIND[kind];
      let lane = (Math.random() * 2 - 1) * LANE_SPREAD;
      for (let attempt = 0; attempt < 6; attempt++) {
        const crowded = zombies.some(
          (z) => z.state !== "dead" && Math.abs(z.lane - lane) < 0.18 && z.depth < 0.28
        );
        if (!crowded) break;
        lane = (Math.random() * 2 - 1) * LANE_SPREAD;
      }
      zombies.push({
        id: nextId++,
        kind,
        depth: 0.035 + Math.random() * 0.02,
        lane,
        hp: spec.hp,
        maxHp: spec.hp,
        speed: spec.speed + wave * (kind === "runner" ? WAVE_SPEED_RUNNER : WAVE_SPEED_OTHER),
        leg: 1,
        state: "walk",
        anim: Math.random(),
        flash: 0,
        deadT: 0,
        attackCd: 0.4,
        groundSpeed: 0
      });
    }
    function camera() {
      const aspect = cssW / Math.max(1, cssH);
      let viewH = worldH / zoom;
      let viewW = viewH * aspect;
      if (viewW > worldW) {
        viewW = worldW;
        viewH = viewW / aspect;
      }
      const amp = (breathHeld && breath > 0.02 ? SWAY_HELD : SWAY_IDLE + (1 - breath) * SWAY_EXHAUST + (hurt > 0 ? SWAY_HURT : 0)) * (reduceMotion ? 0.25 : 1) * (1 + gasp);
      const swayX = Math.sin(swayT * 1.35) * amp + Math.sin(swayT * 0.47) * amp * 0.35;
      const swayY = Math.cos(swayT * 1.05) * amp * 0.62;
      const cx = clamp(lookX + swayX, viewW / 2, worldW - viewW / 2);
      const cy = clamp(lookY + swayY - recoil, viewH / 2, worldH - viewH / 2);
      return { cx, cy, viewW, viewH, swayX, swayY };
    }
    function screenScale(cam) {
      return cssW / cam.viewW;
    }
    function shakeOffset() {
      return { x: Math.sin(swayT * 37.1) * shake * 0.55, y: Math.cos(swayT * 29.7) * shake * 0.55 };
    }
    function worldFromReticle(cam) {
      // The world point drawn under the crosshair centre: draw() maps (cam.cx, cam.cy)
      // to (reticleX + jx, reticleY + jy), so undo the shake offset and nothing else.
      const scale = screenScale(cam);
      const j = shakeOffset();
      return { x: cam.cx - j.x / scale, y: cam.cy - j.y / scale };
    }
    function zoneAt(z, wx, wy) {
      // Zone under a world point on this zombie's current drawn frame, using the
      // same feet anchor and cell size as draw(): dest box (-cell/2, -0.9 cell, cell, cell).
      const box = bodyOf(z);
      const u = (wx - box.feetX) / box.cell + 0.5;
      const v = (wy - box.feetY) / box.cell + 0.9;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
      const map = zones[z.kind];
      const f = walkFrame(z);
      if (!map) {
        if (wx < box.x || wx > box.x + box.w || wy < box.y || wy > box.y + box.h) return 0;
        const rel = (wy - box.y) / box.h;
        return rel < 0.14 ? 1 : rel < 0.5 ? 2 : 4;
      }
      const col = f % WALK_COLS;
      const row = Math.floor(f / WALK_COLS);
      const zx = col * ZONE_CELL + Math.floor(u * ZONE_CELL);
      const zy = row * ZONE_CELL + Math.floor(v * ZONE_CELL);
      return map.ids[zy * map.w + zx] || 0;
    }
    function zoneCentroid(z, id, side = 0) {
      const map = zones[z.kind];
      if (!map) return null;
      const f = walkFrame(z);
      const col = f % WALK_COLS;
      const row = Math.floor(f / WALK_COLS);
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < ZONE_CELL; y++) {
        for (let x = 0; x < ZONE_CELL; x++) {
          if (side < 0 && x >= ZONE_CELL / 2 || side > 0 && x < ZONE_CELL / 2) continue;
          if (map.ids[(row * ZONE_CELL + y) * map.w + col * ZONE_CELL + x] === id) {
            sx += x + 0.5;
            sy += y + 0.5;
            n++;
          }
        }
      }
      if (!n) return null;
      const box = bodyOf(z);
      return { x: box.feetX + (sx / n / ZONE_CELL - 0.5) * box.cell, y: box.feetY + (sy / n / ZONE_CELL - 0.9) * box.cell };
    }
    function toast(x, y, text, tone) {
      floaters.push({ x, y, text, life: 1.15, tone });
    }
    function splat(screenX, screenY) {
      glass.push({
        x: screenX / cssW,
        y: screenY / cssH,
        life: 7,
        frame: Math.floor(Math.random() * 4),
        rot: Math.random() * Math.PI,
        scale: 0.45 + Math.random() * 0.7
      });
      if (glass.length > 7) glass.shift();
    }
    function resolveShot(shot) {
      const cam = camera();
      const ordered = [];
      for (const z of zombies) if (z.state !== "dead") ordered.push({ depth: z.depth, z });
      for (const c of crates) if (c.alive) ordered.push({ depth: c.depth, c });
      ordered.sort((a, b) => b.depth - a.depth);
      const poiX = shot.aimX;
      const poiY = shot.aimY;
      for (const item of ordered) {
        if (item.c) {
          if (!crateHit(item.c, poiX, poiY)) continue;
          detonate(item.c);
          lastHit = { id: 0, kind: "crate", zone: "crate", killed: true, x: poiX, y: poiY };
          return;
        }
        const z = item.z;
        const id = zoneAt(z, poiX, poiY);
        if (!id) continue;
        const zone = ZONE[id];
        const m2 = metersOf(z.depth);
        const box = bodyOf(z);
        let gained = 0;
        let label = "";
        if (zone === "head") {
          z.hp = 0;
          gained = Math.round((160 + m2) * (1 + Math.min(streak, 8) * 0.12));
          label = m2 >= 280 ? "LONG HEADSHOT" : "HEADSHOT";
          hitstop = reduceMotion ? 0 : 0.12;
        } else if (zone === "torso") {
          z.hp -= TORSO_DMG[z.kind];
          gained = Math.round((60 + m2 * 0.3) * (1 + Math.min(streak, 8) * 0.1));
          label = z.hp <= 0 ? "BODY KILL" : "BODY";
        } else {
          z.hp -= LIMB_DMG[z.kind];
          if (zone === "leg") z.leg = Math.min(z.leg, 0.52);
          gained = 25;
          label = zone === "leg" ? "LEG" : "ARM";
        }
        streak += 1;
        z.flash = 0.12;
        score += gained;
        lastHit = { id: z.id, kind: z.kind, zone, killed: z.hp <= 0, x: poiX, y: poiY };
        toast(box.feetX, box.y - (zone === "head" ? 18 : 0), `${label}  ${gained}`, zone === "head" ? "brass" : "bone");
        if (z.hp <= 0) {
          z.state = "dead";
          z.deadT = 0;
          if (zone === "head") audio.headshot();
          else audio.hit(true);
          if (!reduceMotion) shake = Math.max(shake, SHAKE_KILL);
        } else {
          audio.hit(false);
          z.depth = Math.max(0.04, z.depth - 0.012);
        }
        const scale = screenScale(cam);
        const sx = reticleX + (poiX - cam.cx) * scale;
        const sy = reticleY + (poiY - cam.cy) * scale;
        if (zone === "head") splat(sx, sy);
        puffs.push({ x: poiX, y: poiY, life: zone === "head" ? 0.42 : 0.28, frame: zone === "head" ? 3 : 2, size: zone === "head" ? 1.6 : 1 });
        save();
        return;
      }
      streak = 0;
      lastHit = { id: 0, kind: null, zone: "miss", killed: false, x: poiX, y: poiY };
      puffs.push({ x: poiX, y: poiY, life: 0.22, frame: 0 });
      audio.miss();
    }
    function fire() {
      if (phase !== "play") return;
      audio.unlock();
      if (reload > 0 || bolt > 0) return;
      if (mag <= 0) {
        audio.empty();
        setBanner(reserve > 0 ? "Empty. Reload." : "No rounds left.", 1.1);
        return;
      }
      const cam = camera();
      const aim = worldFromReticle(cam);
      const flight = SHOT_FLIGHT;
      mag -= 1;
      bolt = BOLT_TIME;
      muzzle = MUZZLE_TIME;
      shake = Math.max(shake, reduceMotion ? 0 : SHAKE_FIRE);
      recoil += reduceMotion ? 0 : RECOIL_KICK / zoom;
      const shot = { life: 0, flight, aimX: aim.x, aimY: aim.y, wind, resolved: false };
      shots.push(shot);
      audio.shot();
      if (flight <= 0) {
        shot.resolved = true;
        resolveShot(shot);
      }
    }
    function startReload() {
      if (phase !== "play") return;
      if (mag >= MAG || reserve <= 0) return;
      const need = MAG - mag;
      const take = Math.min(need, reserve);
      mag += take;
      reserve -= take;
      reload = 0;
      audio.bolt();
    }
    function lookSens() {
      return lerp(1, SCOPED_SENS, clamp((zoom - ZOOM_WIDE) / (ZOOM_SCOPED - ZOOM_WIDE), 0, 1));
    }
    function setZoomTarget(value) {
      const next = clamp(value, ZOOM_MIN, ZOOM_MAX);
      if (Math.abs(next - zoomTarget) < 1e-4) {
        glassBtn.classList.toggle("is-on", zoomTarget > (ZOOM_WIDE + ZOOM_SCOPED) / 2);
        return;
      }
      zoomFrom = zoom;
      zoomTarget = next;
      zoomBlend = 0;
      glassBtn.classList.toggle("is-on", zoomTarget > (ZOOM_WIDE + ZOOM_SCOPED) / 2);
    }
    function toggleZoom() {
      const mid = (ZOOM_WIDE + ZOOM_SCOPED) / 2;
      setZoomTarget(zoomTarget > mid ? ZOOM_WIDE : ZOOM_SCOPED);
    }
    function engage() {
      audio.unlock();
      phase = "play";
      card.hidden = true;
      hp = 100;
      mag = MAG;
      reserve = 30;
      score = 0;
      streak = 0;
      bolt = 0;
      reload = 0;
      zombies.length = 0;
      shots.length = 0;
      breath = 1;
      hurt = 0;
      recoil = 0;
      muzzle = 0;
      zoom = ZOOM_WIDE;
      zoomTarget = ZOOM_WIDE;
      zoomFrom = ZOOM_WIDE;
      zoomBlend = 1;
      glassBtn.classList.remove("is-on");
      beginWave(1, true);
    }
    function die() {
      phase = "dead";
      save();
      card.hidden = false;
      card.querySelector(".dz-kicker").textContent = "The line broke";
      card.querySelector("h1").textContent = "Nest lost";
      card.querySelector(".dz-lead").textContent = `Wave ${wave}. Score ${score.toLocaleString("en-GB")}. Best ${record.bestScore.toLocaleString("en-GB")}, wave ${record.bestWave}.`;
      const list = card.querySelector("ul");
      if (list instanceof HTMLElement) list.hidden = true;
      startBtn.textContent = "Take the glass again";
      const note = card.querySelector(".dz-note");
      if (note) note.textContent = "Same street. They do not get tired.";
    }
    function togglePause() {
      if (phase === "play") {
        phase = "pause";
        setBanner("Holding.", 8);
      } else if (phase === "pause") {
        phase = "play";
        bannerT = 0;
      }
    }
    function step(dt) {
      swayT += dt;
      if (bgFade < 1) bgFade = Math.min(1, bgFade + dt / BG_FADE);
      blastFlash = Math.max(0, blastFlash - dt * 1.6);
      for (const b of blasts) b.t += dt;
      for (let i = blasts.length - 1; i >= 0; i--) if (blasts[i].t > blasts[i].life) blasts.splice(i, 1);
      windIn -= dt;
      if (windIn <= 0) {
        windTarget = (Math.random() * 2 - 1) * (4.5 + Math.min(wave, 8) * 0.35);
        windIn = 7 + Math.random() * 6;
      }
      wind = lerp(wind, windTarget, 1 - Math.exp(-dt * 0.55));
      if (phase !== "play") return;
      const sim = hitstop > 0 ? dt * 0.2 : dt;
      hitstop = Math.max(0, hitstop - dt);
      shake = Math.max(0, shake - dt * 18);
      if (recoil !== 0) {
        recoil -= recoil * (1 - Math.exp(-dt * RECOIL_RECOVER));
        if (Math.abs(recoil) < 0.02) recoil = 0;
      }
      muzzle = Math.max(0, muzzle - dt);
      hurt = Math.max(0, hurt - dt);
      gasp = Math.max(0, gasp - dt);
      if (breathHeld && breath > 0) breath = Math.max(0, breath - dt * 0.28);
      else breath = Math.min(1, breath + dt * 0.16);
      if (breathHeld && breath <= 0) {
        breathHeld = false;
        gasp = 0.7;
      }
      if (zoomBlend < 1) {
        zoomBlend = Math.min(1, zoomBlend + dt / ZOOM_TRANSITION);
        const ease = zoomBlend * zoomBlend * (3 - 2 * zoomBlend);
        zoom = lerp(zoomFrom, zoomTarget, ease);
        if (zoomBlend >= 1) zoom = zoomTarget;
      }
      let panX = 0;
      let panY = 0;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) panX -= 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) panX += 1;
      if (keys.has("KeyW") || keys.has("ArrowUp")) panY -= 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) panY += 1;
      const camNow = camera();
      const sens = lookSens();
      const pan = camNow.viewW * 0.48 * dt * sens;
      lookX = clamp(lookX + panX * pan, 40, worldW - 40);
      lookY = clamp(lookY + panY * pan * (cssH / cssW), 40, worldH - 40);
      bolt = Math.max(0, bolt - sim);
      spawnIn -= sim;
      const aliveCount = zombies.filter((z) => z.state !== "dead").length;
      if (queue.length && spawnIn <= 0 && aliveCount < 9) {
        spawnOne();
        spawnIn = Math.max(0.48, 1.55 - wave * 0.08);
      }
      let threat = 0;
      for (const z of zombies) {
        const cadence = z.state === "walk" ? z.groundSpeed / KIND[z.kind].stride : z.state === "attack" ? ATTACK_CADENCE : 0;
        z.anim = (z.anim + sim * cadence) % 1;
        z.flash = Math.max(0, z.flash - sim);
        if (z.state === "dead") {
          z.deadT += sim;
          continue;
        }
        if (z.state === "attack" || z.depth >= 0.985) {
          z.state = "attack";
          z.depth = 0.99;
          z.attackCd -= sim;
          threat = 1;
          if (z.attackCd <= 0) {
            hp -= KIND[z.kind].dmg;
            hurt = 0.35;
            shake = Math.max(shake, SHAKE_HURT);
            audio.hurt();
            z.attackCd = 0.85;
            if (hp <= 0) {
              hp = 0;
              die();
              return;
            }
          }
          continue;
        }
        z.groundSpeed = z.speed * z.leg * (1 + wave * WAVE_DEPTH_SCALE);
        z.depth += z.groundSpeed * sim;
        if (z.depth > threat) threat = z.depth;
      }
      if (threat > 0.72 && Math.random() < dt * (threat > 0.9 ? 2.4 : 1.1)) audio.heart();
      for (const shot of shots) {
        if (shot.resolved) continue;
        shot.life += sim;
        if (shot.life >= shot.flight) {
          shot.resolved = true;
          resolveShot(shot);
        }
      }
      for (let i = shots.length - 1; i >= 0; i--) if (shots[i].resolved && shots[i].life > shots[i].flight + 0.05) shots.splice(i, 1);
      for (let i = zombies.length - 1; i >= 0; i--) if (zombies[i].state === "dead" && zombies[i].deadT > 1.05) zombies.splice(i, 1);
      for (let i = puffs.length - 1; i >= 0; i--) {
        puffs[i].life -= sim;
        if (puffs[i].life <= 0) puffs.splice(i, 1);
      }
      for (let i = floaters.length - 1; i >= 0; i--) {
        floaters[i].life -= dt;
        floaters[i].y -= dt * 28;
        if (floaters[i].life <= 0) floaters.splice(i, 1);
      }
      for (const g of glass) g.life -= dt * 0.35;
      for (let i = glass.length - 1; i >= 0; i--) if (glass[i].life <= 0) glass.splice(i, 1);
      const still = zombies.some((z) => z.state !== "dead");
      if (!queue.length && !still && spawnIn <= 0) {
        clearIn += sim;
        if (clearIn > 1.4) {
          reserve = Math.min(48, reserve + 4);
          beginWave(wave + 1);
          save();
        }
      } else clearIn = 0;
      bannerT = Math.max(0, bannerT - dt);
    }

    function reticleBlend() {
      const u = clamp((zoom - RETICLE_SWITCH_LO) / (RETICLE_SWITCH_HI - RETICLE_SWITCH_LO), 0, 1);
      return u * u * (3 - 2 * u);
    }
    function strokePair(build, core, halo, color, alpha) {
      if (alpha <= 0.01) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = "butt";
      ctx.lineJoin = "miter";
      ctx.beginPath();
      build();
      ctx.strokeStyle = "rgba(6,7,6,0.9)";
      ctx.lineWidth = halo;
      ctx.stroke();
      ctx.beginPath();
      build();
      ctx.strokeStyle = color;
      ctx.lineWidth = core;
      ctx.stroke();
      ctx.restore();
    }
    function drawReticle(dpr) {
      // Drawn in CSS pixels at the crosshair centre (reticleX, reticleY), which is
      // the point worldFromReticle() tests. Thickness is in CSS px, so the canvas
      // DPR transform scales it with device pixels and zoom does not thicken it.
      const hair = Math.max(1, Math.round(1.15 * dpr)) / dpr;
      const thin = Math.max(hair, Math.round(1.05 * dpr) / dpr);
      const thick = Math.max(thin * 2.2, Math.round(2.6 * dpr) / dpr);
      const halo = thin + Math.max(1.4, Math.round(1.6 * dpr) / dpr);
      const haloThick = thick + Math.max(1.6, Math.round(1.8 * dpr) / dpr);
      const bone = "rgba(232,224,206,0.96)";
      const scoped = reticleBlend();
      const wide = 1 - scoped;

      if (wide > 0.01) {
        const gap = 5;
        const arm = 16;
        strokePair(() => {
          ctx.moveTo(-arm, 0);
          ctx.lineTo(-gap, 0);
          ctx.moveTo(gap, 0);
          ctx.lineTo(arm, 0);
          ctx.moveTo(0, -arm);
          ctx.lineTo(0, -gap);
          ctx.moveTo(0, gap);
          ctx.lineTo(0, arm);
        }, thin, halo, bone, wide);
      }

      if (scoped > 0.01) {
        const gap = 7;
        const thinEnd = 52;
        const postEnd = 132;
        // Thin duplex lines inside, heavier posts outside.
        strokePair(() => {
          ctx.moveTo(-thinEnd, 0);
          ctx.lineTo(-gap, 0);
          ctx.moveTo(gap, 0);
          ctx.lineTo(thinEnd, 0);
          ctx.moveTo(0, -thinEnd);
          ctx.lineTo(0, -gap);
          ctx.moveTo(0, gap);
          ctx.lineTo(0, thinEnd);
        }, thin, halo, bone, scoped);
        strokePair(() => {
          ctx.moveTo(-postEnd, 0);
          ctx.lineTo(-thinEnd, 0);
          ctx.moveTo(thinEnd, 0);
          ctx.lineTo(postEnd, 0);
          ctx.moveTo(0, -postEnd);
          ctx.lineTo(0, -thinEnd);
          ctx.moveTo(0, thinEnd);
          ctx.lineTo(0, postEnd);
        }, thick, haloThick, bone, scoped);
        // Small mil ticks on the thin section, kept off the centre.
        strokePair(() => {
          for (const d of [18, 30, 42]) {
            const tick = 3.2;
            ctx.moveTo(-d, -tick);
            ctx.lineTo(-d, tick);
            ctx.moveTo(d, -tick);
            ctx.lineTo(d, tick);
            ctx.moveTo(-tick, d);
            ctx.lineTo(tick, d);
            if (d < 42) {
              ctx.moveTo(-tick, -d);
              ctx.lineTo(tick, -d);
            }
          }
        }, hair, hair + 1.3, bone, scoped * 0.92);
      }

      // One centre dot for both styles: exactly the impact point.
      // Solid dot, thin dark outline so it reads as a point, not a ring.
      const dot = Math.max(1.7, Math.round(1.8 * dpr) / dpr);
      const rim = Math.max(0.7, Math.round(0.8 * dpr) / dpr);
      ctx.beginPath();
      ctx.arc(0, 0, dot, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(244,226,176,1)";
      ctx.fill();
      ctx.lineWidth = rim;
      ctx.strokeStyle = "rgba(6,7,6,0.95)";
      ctx.stroke();
    }

    function draw() {
      if (!ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      const pxW = Math.round(cssW * dpr);
      const pxH = Math.round(cssH * dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      reticleX = cssW / 2;
      reticleY = cssH / 2 - Math.min(28, cssH * 0.03);
      const radius = Math.min(cssW, cssH) * 0.44;
      const cam = camera();
      const scale = screenScale(cam);
      const j = shakeOffset();
      const jx = j.x;
      const jy = j.y;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.fillStyle = "#070806";
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.save();
      ctx.translate(reticleX + jx, reticleY + jy);
      ctx.scale(scale, scale);
      ctx.translate(-cam.cx, -cam.cy);
      const currentBg = streets[bgIndex] || art.street;
      const previousBg = streets[bgPrev] || art.street;
      if (bgFade < 1 && previousBg) ctx.drawImage(previousBg, 0, 0, worldW, worldH);
      if (currentBg) {
        ctx.save();
        ctx.globalAlpha = bgFade < 1 && previousBg ? bgFade : 1;
        ctx.drawImage(currentBg, 0, 0, worldW, worldH);
        ctx.restore();
      } else if (!previousBg) {
        ctx.fillStyle = "#1a221c";
        ctx.fillRect(0, 0, worldW, worldH);
      }
      ctx.fillStyle = "rgba(8,10,8,0.18)";
      ctx.fillRect(0, horizonY(), worldW, worldH - horizonY());
      const drawList = [
        ...zombies.map((z) => ({ depth: z.depth, z })),
        ...crates.filter((c) => c.alive).map((c) => ({ depth: c.depth, c }))
      ].sort((a, b) => a.depth - b.depth);
      for (const item of drawList) {
        if (item.c) {
          const c = item.c;
          const box = crateBox(c);
          if (art.crate) {
            ctx.save();
            ctx.globalAlpha = 0.55 + 0.45 * clamp(c.depth * 1.4, 0, 1);
            ctx.drawImage(art.crate, box.x, box.y, box.w, box.h);
            ctx.restore();
          } else {
            ctx.fillStyle = "#5a4632";
            ctx.fillRect(box.x, box.y, box.w, box.h);
          }
          continue;
        }
        const z = item.z;
        const box = bodyOf(z);
        const img = art[z.kind];
        const cell = box.cell;
        const alpha = z.state === "dead" ? 1 - z.deadT : 0.55 + 0.45 * clamp(z.depth * 1.4, 0, 1);
        ctx.save();
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.translate(box.feetX, box.feetY);
        if (z.state === "dead") ctx.rotate(Math.min(1.1, z.deadT * 1.4) * (z.id % 2 ? 1 : -1));
        if (img) {
          const frame2 = z.state === "dead" ? 0 : walkFrame(z);
          const col = frame2 % WALK_COLS;
          const row = Math.floor(frame2 / WALK_COLS);
          const fw = img.width / WALK_COLS;
          const fh = img.height / (WALK_FRAMES / WALK_COLS);
          ctx.drawImage(img, col * fw, row * fh, fw, fh, -cell / 2, -cell * 0.9, cell, cell);
        } else {
          ctx.fillStyle = z.kind === "brute" ? "#3e4a36" : z.kind === "runner" ? "#6d6458" : "#51483e";
          ctx.fillRect(-box.w / 2, -box.h, box.w, box.h);
        }
        if (z.flash > 0 && img) {
          // Brighten the sprite itself rather than a square around it.
          const frame3 = z.state === "dead" ? 0 : walkFrame(z);
          const fw3 = img.width / WALK_COLS;
          const fh3 = img.height / (WALK_FRAMES / WALK_COLS);
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = clamp(z.flash * 5, 0, 0.6);
          ctx.drawImage(img, frame3 % WALK_COLS * fw3, Math.floor(frame3 / WALK_COLS) * fh3, fw3, fh3, -cell / 2, -cell * 0.9, cell, cell);
        }
        ctx.restore();
      }
      for (const puff of puffs) {
        const img = art.blood;
        if (!img) continue;
        const frame2 = puff.frame % 4;
        const fw = img.width / 2;
        const fh = img.height / 2;
        ctx.globalAlpha = clamp(puff.life * 3, 0, 1);
        ctx.drawImage(
          img,
          frame2 % 2 * fw,
          Math.floor(frame2 / 2) * fh,
          fw,
          fh,
          puff.x - 36 * (puff.size || 1),
          puff.y - 36 * (puff.size || 1),
          72 * (puff.size || 1),
          72 * (puff.size || 1)
        );
        ctx.globalAlpha = 1;
      }
      for (const floater of floaters) {
        ctx.save();
        ctx.globalAlpha = clamp(floater.life, 0, 1);
        ctx.fillStyle = floater.tone === "brass" ? "#e6d7a8" : "#f2efe6";
        ctx.font = "600 22px 'Barlow Condensed', Impact, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(floater.text, floater.x, floater.y);
        ctx.restore();
      }
      for (const b of blasts) {
        const u = clamp(b.t / b.life, 0, 1);
        const r = 28 + u * BLAST_RADIUS;
        ctx.save();
        ctx.fillStyle = `rgba(36,34,32,${0.38 * (1 - u)})`;
        for (let k = 0; k < 6; k++) {
          const ang = k * 1.05 + 0.4;
          const sr = (40 + u * 150) * (0.35 + 0.1 * k);
          ctx.beginPath();
          ctx.arc(b.x + Math.cos(ang) * sr * 0.55, b.y - 20 - u * 70 - k * 6, 22 + u * 48, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = "lighter";
        const fire = ctx.createRadialGradient(b.x, b.y, 2, b.x, b.y, 90 + u * 220);
        fire.addColorStop(0, `rgba(255,244,210,${0.95 * (1 - u)})`);
        fire.addColorStop(0.28, `rgba(255,150,40,${0.75 * (1 - u)})`);
        fire.addColorStop(0.7, `rgba(180,60,16,${0.28 * (1 - u)})`);
        fire.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = fire;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 90 + u * 220, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      if (blastFlash > 0) {
        ctx.fillStyle = `rgba(255,196,120,${blastFlash * 0.38})`;
        ctx.fillRect(0, 0, cssW, cssH);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cssW, cssH);
      ctx.arc(reticleX, reticleY, radius, 0, Math.PI * 2, true);
      ctx.fillStyle = "rgba(5,6,5,0.93)";
      ctx.fill("evenodd");
      ctx.beginPath();
      ctx.arc(reticleX, reticleY, radius, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(196,163,90,0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(reticleX, reticleY, radius - 7, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(196,163,90,0.35)";
      ctx.stroke();
      const aim = worldFromReticle(cam);
      const ranged = metersOf(depthAtY(aim.y));
      ctx.translate(reticleX, reticleY);
      drawReticle(dpr);
      ctx.restore();
      if (art.blood) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(reticleX, reticleY, radius - 2, 0, Math.PI * 2);
        ctx.clip();
        for (const g of glass) {
          const frame2 = g.frame % 4;
          const fw = art.blood.width / 2;
          const fh = art.blood.height / 2;
          const size = 90 * g.scale;
          ctx.save();
          ctx.globalAlpha = clamp(g.life / 3, 0, 0.85);
          ctx.translate(g.x * cssW, g.y * cssH);
          ctx.rotate(g.rot);
          ctx.drawImage(
            art.blood,
            frame2 % 2 * fw,
            Math.floor(frame2 / 2) * fh,
            fw,
            fh,
            -size / 2,
            -size / 2,
            size,
            size
          );
          ctx.restore();
        }
        ctx.restore();
      }
      if (muzzle > 0) {
        const glow = clamp(muzzle / MUZZLE_TIME, 0, 1);
        const flash = ctx.createRadialGradient(reticleX, cssH * 0.78, 6, reticleX, cssH * 0.86, Math.max(cssW, cssH) * 0.42);
        flash.addColorStop(0, `rgba(255,236,190,${0.72 * glow})`);
        flash.addColorStop(0.28, `rgba(255,150,48,${0.3 * glow})`);
        flash.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = flash;
        ctx.fillRect(0, 0, cssW, cssH);
      }
      if (hurt > 0) {
        ctx.fillStyle = `rgba(120,24,18,${hurt * 0.45})`;
        ctx.fillRect(0, 0, cssW, cssH);
      }
      const hpRatio = clamp(hp / 100, 0, 1);
      hpEl.innerHTML = `<span>HP</span><b style="--p:${hpRatio}">${Math.ceil(hp)}</b><small>W${wave}</small>`;
      rangeEl.textContent = phase === "brief" ? "Dot is true" : `${Math.round(ranged)} m`;
      const windAbs = Math.abs(wind);
      windEl.textContent = `${zoom.toFixed(1)}\xD7`;
      const boltLabel = reload > 0 ? "RELOAD" : bolt > 0 ? "BOLT" : mag === 0 ? "EMPTY" : "READY";
      ammoEl.innerHTML = `<span>${boltLabel}</span><b>${"\u25CF".repeat(mag)}${"\u25CB".repeat(MAG - mag)}</b><small>${reserve} rnd</small><em>${score.toLocaleString("en-GB")}</em>`;
      bannerEl.textContent = phase === "pause" ? "Holding." : bannerT > 0 ? banner : "";
      bannerEl.style.opacity = phase === "pause" || bannerT > 0 ? "1" : "0";
      breathBtn.classList.toggle("is-on", breathHeld);
      breathBtn.style.setProperty("--breath", String(breath));
    }
    function frame(now) {
      if (!alive) return;
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      const dt = Math.min(0.05, (now - last) / 1e3);
      last = now;
      step(dt);
      draw();
      raf = requestAnimationFrame(frame);
    }
    function onKeyDown(e) {
      if (e.repeat) return;
      keys.add(e.code);
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
      if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "Space") breathHeld = true;
      if (phase === "brief" && (e.code === "Enter" || e.code === "Space")) {
        engage();
        return;
      }
      if (e.code === "Escape") togglePause();
      if (e.code === "KeyR") startReload();
      if (e.code === "KeyV") toggleZoom();
      if (e.code === "KeyF" || e.code === "Enter") fire();
    }
    function onKeyUp(e) {
      keys.delete(e.code);
      if (!keys.has("ShiftLeft") && !keys.has("ShiftRight") && !keys.has("Space")) {
        if (!breathBtn.matches(":active")) breathHeld = false;
      }
    }
    function onBlur() {
      keys.clear();
      breathHeld = false;
      dragging = false;
      pinching = false;
      pointers.clear();
      pointerId = null;
    }
    function pointerPos(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
    function pinchDistance() {
      if (pointers.size < 2) return 0;
      const pts = [...pointers.values()];
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
    function onPointerDown(e) {
      if (e.target.closest("button")) return;
      audio.unlock();
      if (phase === "brief") return;
      if (e.button === 2) {
        toggleZoom();
        return;
      }
      if (e.button !== 0 && e.pointerType === "mouse") return;
      pointers.set(e.pointerId, pointerPos(e));
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size >= 2) {
        pinching = true;
        dragging = false;
        dragDist = 0;
        pointerId = null;
        pinchStartDist = pinchDistance();
        pinchStartZoom = zoomTarget;
        return;
      }
      dragging = true;
      dragDist = 0;
      pointerId = e.pointerId;
    }
    function onPointerMove(e) {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pointerPos(e));
      if (pinching && pointers.size >= 2 && pinchStartDist > 8) {
        setZoomTarget(pinchStartZoom * (pinchDistance() / pinchStartDist));
        return;
      }
      if (!dragging || e.pointerId !== pointerId || phase === "brief") return;
      const cam = camera();
      const scale = cssW / cam.viewW;
      const sens = lookSens();
      lookX = clamp(lookX + e.movementX / scale * sens, 40, worldW - 40);
      lookY = clamp(lookY + e.movementY / scale * sens, 40, worldH - 40);
      dragDist += Math.abs(e.movementX) + Math.abs(e.movementY);
    }
    function onPointerUp(e) {
      pointers.delete(e.pointerId);
      if (pinching) {
        if (pointers.size < 2) {
          pinching = false;
          pinchStartDist = 0;
          if (pointers.size === 1) {
            pointerId = [...pointers.keys()][0];
            dragging = true;
            dragDist = 999;
          } else {
            dragging = false;
            pointerId = null;
          }
        }
        return;
      }
      if (e.pointerId !== pointerId) return;
      const tap = dragDist < 8 && e.pointerType !== "touch";
      dragging = false;
      pointerId = null;
      if (tap) fire();
    }
    function onWheel(e) {
      if (phase === "brief" || phase === "dead") return;
      e.preventDefault();
      const step = e.deltaY > 0 ? -0.28 : 0.28;
      setZoomTarget(zoomTarget + step);
    }
    startBtn.addEventListener("click", () => {
      audio.unlock();
      engage();
    });
    breathBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      breathHeld = true;
      audio.unlock();
    });
    const releaseBreath = () => {
      if (!keys.has("ShiftLeft") && !keys.has("ShiftRight") && !keys.has("Space")) breathHeld = false;
    };
    breathBtn.addEventListener("pointerup", releaseBreath);
    breathBtn.addEventListener("pointerleave", releaseBreath);
    breathBtn.addEventListener("pointercancel", releaseBreath);
    reloadBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      audio.unlock();
      startReload();
    });
    reloadBtn.addEventListener("click", (e) => e.preventDefault());
    glassBtn.addEventListener("click", () => {
      audio.unlock();
      toggleZoom();
    });
    fireBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      audio.unlock();
      fire();
    });
    fireBtn.addEventListener("click", (e) => e.preventDefault());
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("visibilitychange", onHide);
    function onHide() {
      if (document.hidden && phase === "play") togglePause();
      last = performance.now();
    }
    window.__controlsTest = {
      setKeys(codes) {
        keys.clear();
        for (const code of codes) keys.add(code);
        breathHeld = codes.includes("ShiftLeft") || codes.includes("ShiftRight") || codes.includes("Space");
      },
      getLookX: () => lookX,
      getYaw: () => 0,
      getSpeed: () => phase === "play" ? 1 : 0,
      getZoom: () => zoom,
      beginWave,
      getBackground: () => ({ index: bgIndex, prev: bgPrev, fade: bgFade, file: BG_FILES[bgIndex] }),
      getZoomTarget: () => zoomTarget,
      setZoomTarget,
      toggleZoom,
      fire,
      getBolt: () => bolt,
      getAmmo: () => ({ mag, reserve, reload }),
      spend(n) { mag = Math.max(0, mag - n); },
      startReload,
      getMuzzle: () => muzzle,
      stageCrates(list) {
        crates.length = 0;
        for (const c of list) crates.push({ depth: c.depth, lane: c.lane, alive: true });
      },
      crates: () => crates.map((c) => ({ depth: c.depth, lane: c.lane, alive: c.alive, box: crateBox(c) })),
      blasts: () => blasts.map((b) => ({ t: b.t, life: b.life })),
      stage(list) {
        queue = [];
        spawnIn = 999;
        zombies.length = 0;
        for (const s of list) {
          const spec = KIND[s.kind];
          zombies.push({ id: nextId++, kind: s.kind, depth: s.depth, lane: s.lane, hp: spec.hp, maxHp: spec.hp, speed: s.speed ?? spec.speed, leg: 1, state: "walk", anim: s.anim ?? 0, flash: 0, deadT: 0, attackCd: 0.4, groundSpeed: 0 });
        }
      },
      look(x, y) {
        lookX = x;
        lookY = y;
      },
      ready() {
        bolt = 0;
        reload = 0;
        mag = MAG;
      },
      lastHit: () => lastHit,
      zoneCentroid(id, zone, side = 0) {
        const z = zombies.find((q) => q.id === id);
        const key = Number(Object.keys(ZONE).find((k) => ZONE[k] === zone));
        return z ? zoneCentroid(z, key, side) : null;
      },
      aimAndFire(x, y) {
        // Steer the glass so the crosshair centre sits on (x, y), then fire in the same task.
        for (let i = 0; i < 4; i++) {
          const aim = worldFromReticle(camera());
          lookX += x - aim.x;
          lookY += y - aim.y;
        }
        const aim = worldFromReticle(camera());
        fire();
        return { aimX: aim.x, aimY: aim.y, hit: lastHit };
      },
      zombies: () => zombies.map((z) => ({ id: z.id, kind: z.kind, depth: z.depth, state: z.state, hp: z.hp, frame: walkFrame(z), body: bodyOf(z) }))
    };
    const cleanups = [];
    function resizeObserve() {
      const ro = new ResizeObserver(() => {
        const rect = canvas.getBoundingClientRect();
        cssW = Math.max(1, rect.width);
        cssH = Math.max(1, rect.height);
      });
      ro.observe(canvas);
      cleanups.push(() => ro.disconnect());
    }
    resizeObserve();
    raf = requestAnimationFrame(frame);
    return {
      unmount() {
        alive = false;
        cancelAnimationFrame(raf);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        document.removeEventListener("visibilitychange", onHide);
        canvas.removeEventListener("wheel", onWheel);
        audio.close();
        delete window.__controlsTest;
        for (const fn of cleanups) fn();
        root2.innerHTML = "";
      }
    };
  }
  function makeAudio() {
    let ctx = null;
    let lastHeart = 0;
    const noiseBuffers = /* @__PURE__ */ new Map();
    function context() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC();
      }
      return ctx;
    }
    function noiseBuffer(duration) {
      const c = context();
      const key = `${duration}|${c.sampleRate}`;
      let buffer = noiseBuffers.get(key);
      if (buffer) return buffer;
      const count = Math.max(1, Math.floor(c.sampleRate * duration));
      buffer = c.createBuffer(1, count, c.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < count; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / count);
      noiseBuffers.set(key, buffer);
      return buffer;
    }
    function preload() {
      for (const duration of [0.45, 0.16, 0.08, 0.06, 0.05, 0.04, 0.03]) noiseBuffer(duration);
    }
    function unlock() {
      const c = context();
      if (c.state === "suspended") void c.resume();
      preload();
    }
    function noise(duration, freq, gain, type = "lowpass") {
      const c = context();
      const src = c.createBufferSource();
      src.buffer = noiseBuffer(duration);
      const filter = c.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      const g = c.createGain();
      g.gain.value = gain;
      src.connect(filter);
      filter.connect(g);
      g.connect(c.destination);
      src.start();
    }
    function tone(freq, duration, gain, wave = "sine") {
      const c = context();
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      g.gain.setValueAtTime(gain, c.currentTime);
      g.gain.exponentialRampToValueAtTime(1e-3, c.currentTime + duration);
      osc.connect(g);
      g.connect(c.destination);
      osc.start();
      osc.stop(c.currentTime + duration);
    }
    return {
      unlock,
      shot() {
        unlock();
        noise(0.16, 420, 0.45);
        tone(92, 0.18, 0.2, "triangle");
      },
      bolt() {
        unlock();
        noise(0.04, 1800, 0.12, "highpass");
        window.setTimeout(() => noise(0.05, 1400, 0.1, "highpass"), 140);
      },
      empty() {
        unlock();
        noise(0.03, 2200, 0.08, "highpass");
      },
      boom() {
        unlock();
        noise(0.45, 180, 0.55);
        tone(46, 0.5, 0.28, "sine");
        tone(78, 0.28, 0.12, "triangle");
      },
      headshot() {
        unlock();
        noise(0.08, 1300, 0.26, "highpass");
        tone(880, 0.07, 0.06, "square");
        tone(220, 0.16, 0.12, "triangle");
      },
      hit(head) {
        unlock();
        noise(0.08, head ? 900 : 500, head ? 0.22 : 0.16);
        if (head) tone(640, 0.08, 0.05, "square");
      },
      miss() {
        unlock();
        noise(0.06, 240, 0.08);
      },
      hurt() {
        unlock();
        tone(70, 0.2, 0.18, "sawtooth");
      },
      heart() {
        const now = performance.now();
        if (now - lastHeart < 280) return;
        lastHeart = now;
        unlock();
        tone(48, 0.09, 0.12, "sine");
      },
      close() {
        if (ctx) void ctx.close();
        ctx = null;
        noiseBuffers.clear();
      }
    };
  }
  var CSS = `
.dz { position: absolute; inset: 0; background: #0c0e0b; color: #d7d0c2; font-family: "Literata", Georgia, serif; overflow: hidden; user-select: none; -webkit-user-select: none; touch-action: none; }
.dz-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
.dz-top, .dz-bottom, .dz-banner, .dz-card { position: absolute; z-index: 2; }
.dz-top { top: 0; left: 0; right: 0; display: flex; justify-content: space-between; gap: 8px; padding: calc(10px + env(safe-area-inset-top)) 12px 0; pointer-events: none; }
.dz-readout { min-width: 72px; font-family: "Barlow Condensed", "Arial Narrow", Impact, sans-serif; letter-spacing: 0.08em; text-transform: uppercase; font-size: 15px; color: #d7d0c2; text-shadow: 0 1px 2px rgba(0,0,0,0.8); }
.dz-readout-mid { text-align: center; color: #c4a35a; font-size: 22px; letter-spacing: 0.14em; }
.dz-readout b { display: inline-block; margin: 0 6px; font-weight: 600; }
.dz-readout b::before { content: ""; display: inline-block; width: 42px; height: 4px; margin-right: 6px; vertical-align: middle; background: linear-gradient(90deg, #8f2d2a calc(var(--p, 1) * 100%), #2a2c26 calc(var(--p, 1) * 100%)); }
.dz-readout small { color: #6e7568; margin-left: 4px; }
.dz-banner { left: 0; right: 0; top: 18%; text-align: center; pointer-events: none; font-family: "Barlow Condensed", "Arial Narrow", Impact, sans-serif; letter-spacing: 0.16em; text-transform: uppercase; font-size: clamp(22px, 4vw, 40px); color: #e6d7a8; text-shadow: 0 2px 10px rgba(0,0,0,0.7); transition: opacity 180ms linear; }
.dz-bottom { left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; gap: 8px; padding: 8px 12px calc(10px + env(safe-area-inset-bottom)); pointer-events: none; }
.dz-ammo { pointer-events: none; display: flex; align-items: baseline; gap: 10px; font-family: "Barlow Condensed", "Arial Narrow", Impact, sans-serif; letter-spacing: 0.12em; color: #d7d0c2; }
.dz-ammo b { letter-spacing: 0.18em; color: #c4a35a; font-size: 18px; font-weight: 600; }
.dz-ammo em { margin-left: auto; font-style: normal; color: #e6d7a8; letter-spacing: 0.08em; }
.dz-actions { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
.dz-actions button { pointer-events: auto; min-height: 48px; min-width: 64px; padding: 0 14px; border: 1px solid #8a7340; background: rgba(12,14,11,0.82); color: #d7d0c2; font-family: "Barlow Condensed", "Arial Narrow", Impact, sans-serif; font-size: 16px; letter-spacing: 0.12em; text-transform: uppercase; }
.dz-actions button.is-on { border-color: #c4a35a; color: #e6d7a8; }
#dz-breath { box-shadow: inset 0 calc((1 - var(--breath, 1)) * -48px) 0 rgba(143,45,42,0.55); }
.dz-fire { min-width: 88px !important; background: #8f2d2a !important; color: #f3e6d8 !important; border-color: #c4a35a !important; }
.dz-card { inset: 0; margin: auto; width: min(440px, calc(100% - 28px)); height: fit-content; max-height: calc(100% - 24px); overflow: auto; padding: 22px 22px 18px; background: rgba(12,14,11,0.92); border: 1px solid #3a3428; box-shadow: 0 18px 50px rgba(0,0,0,0.45); }
.dz-card[hidden] { display: none; }
.dz-kicker { margin: 0 0 6px; color: #c4a35a; font-family: "Barlow Condensed", "Arial Narrow", Impact, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; font-size: 14px; }
.dz-card h1 { margin: 0 0 8px; font-family: "Barlow Condensed", "Arial Narrow", Impact, sans-serif; font-weight: 600; font-size: 56px; line-height: 0.9; letter-spacing: 0.02em; }
.dz-lead { margin: 0 0 12px; line-height: 1.45; font-size: 16px; }
.dz-card ul { margin: 0 0 16px; padding-left: 18px; color: #c9c2b4; }
.dz-card li { margin: 0 0 6px; line-height: 1.4; }
.dz-card button { min-height: 48px; width: 100%; border: 0; background: #c4a35a; color: #1a140c; font-family: "Barlow Condensed", "Arial Narrow", Impact, sans-serif; font-size: 20px; letter-spacing: 0.14em; text-transform: uppercase; }
.dz-note { margin: 10px 0 0; color: #6e7568; font-size: 13px; line-height: 1.4; }
@media (max-width: 720px) {
  .dz-card h1 { font-size: 46px; }
  .dz-actions { justify-content: space-between; }
  .dz-actions button { flex: 1; padding: 0 8px; }
}
`;

  // src/game/standalone.ts
  var root = document.getElementById("app");
  if (root) mount(root, { assetBase: "./" });
})();
