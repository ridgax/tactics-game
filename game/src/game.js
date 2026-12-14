// Emberfall Tactics — engine, AI, rendering and input.
// A complete turn-based tactics campaign: 5 heroes, 3 battles, terrain,
// forecasts, ember-abilities, counterattacks and between-battle upgrades.
// No assets and no network: every sprite is drawn with canvas paths.
"use strict";

const $ = (id) => document.getElementById(id);
const canvas = $("board");
let ctx = canvas.getContext("2d"); // rebound briefly when painting portraits
const params = new URLSearchParams(location.search);
const SHOT = params.get("shot");

// Deterministic RNG when a seed is supplied (screenshots / testing).
let rand = Math.random;
if (params.has("seed")) {
  let s = (parseInt(params.get("seed"), 10) || 1) >>> 0;
  rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, SHOT ? Math.min(ms, 30) : ms));
const key = (x, y) => x + "," + y;
const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Stable per-tile hash for procedural decoration.
const hash = (x, y, n = 0) => { let h = (x * 374761393 + y * 668265263 + n * 974634211) >>> 0; h = (h ^ (h >> 13)) * 1274126177 >>> 0; return ((h ^ (h >> 16)) >>> 0) / 4294967296; };

const G = {
  screen: "title", diff: "standard", mapIdx: 0, turn: 1, phase: "player",
  units: [], sel: null, hover: null, cursor: { x: 1, y: 4 }, mode: "idle",
  reach: new Map(), busy: false, started: false,
  campaign: { bonusHp: 0, bonusAtk: 0, heroHp: null },
  snapshot: null,
  stats: { damage: 0, kills: 0, lost: 0, turns: 0, crits: 0 },
  particles: [], floaters: [], tweens: [], shake: 0,
};

const map = () => MAPS[G.mapIdx];
const terrainAt = (x, y) => TERRAIN[map().grid[y][x]];
const unitAt = (x, y) => G.units.find((u) => u.alive && u.x === x && u.y === y) || null;
const heroes = () => G.units.filter((u) => u.side === "hero" && u.alive);
const enemies = () => G.units.filter((u) => u.side === "enemy" && u.alive);
const foesOf = (u) => G.units.filter((o) => o.alive && o.side !== u.side);

function makeUnit(name, cls, side, x, y) {
  const c = CLASSES[cls], d = DIFFICULTY[G.diff];
  const isHero = side === "hero";
  const maxHp = Math.round((c.hp + (isHero ? G.campaign.bonusHp : 0)) * (isHero ? 1 : d.enemyHp));
  return {
    id: name + "-" + cls + "-" + x + "-" + y, name, cls, side, x, y,
    px: x * TILE + TILE / 2, py: y * TILE + TILE / 2,
    hp: maxHp, maxHp,
    atk: c.atk + (isHero ? G.campaign.bonusAtk : d.enemyAtk),
    def: c.def, move: c.move, spd: c.spd, range: c.range, hit: c.hit, crit: c.crit,
    moved: false, acted: false, braced: false, stunned: false, cd: 0,
    critBuff: 0, alive: true, flash: 0, lungeX: 0, lungeY: 0, preMove: null,
    scale: cls === "warlord" ? 1.28 : cls === "brute" ? 1.16 : 1,
  };
}

function setupBattle(idx) {
  G.mapIdx = idx; G.turn = 1; G.phase = "player"; G.mode = "idle";
  G.particles = []; G.floaters = []; G.tweens = [];
  const m = map();
  G.units = HEROES.map((h, i) => {
    const u = makeUnit(h.name, h.cls, "hero", m.heroes[i][0], m.heroes[i][1]);
    if (G.campaign.heroHp && G.campaign.heroHp[h.name] != null)
      u.hp = clamp(G.campaign.heroHp[h.name], 1, u.maxHp);
    return u;
  }).concat(m.enemies.map((e) => makeUnit(e.name, e.cls, "enemy", e.at[0], e.at[1])));
  G.snapshot = Object.fromEntries(heroes().map((u) => [u.name, u.hp]));
  G.sel = heroes()[0]; G.cursor = { x: G.sel.x, y: G.sel.y };
  refreshReach();
  log(`<span class="gold">Battle ${idx + 1}: ${m.name}.</span> ${m.objective}`, true);
  updateHud();
}

function startCampaign() {
  G.campaign = { bonusHp: 0, bonusAtk: 0, heroHp: null };
  G.stats = { damage: 0, kills: 0, lost: 0, turns: 0, crits: 0 };
  G.started = true; G.screen = "battle";
  $("titleScreen").classList.remove("show");
  $("endScreen").classList.remove("show");
  $("log").innerHTML = "";
  setupBattle(0);
  Sfx.unlock(); Sfx.turn();
}

// ---- movement -------------------------------------------------------------
// Dijkstra over terrain costs; occupied tiles block, allies may be passed
// through but not stopped on, enemies block entirely.
function reachable(u) {
  const best = new Map([[key(u.x, u.y), { x: u.x, y: u.y, cost: 0, prev: null }]]);
  const queue = [best.get(key(u.x, u.y))];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (!inBounds(x, y)) continue;
      const t = terrainAt(x, y);
      if (!isFinite(t.cost)) continue;
      const occ = unitAt(x, y);
      if (occ && occ.side !== u.side) continue;
      const cost = cur.cost + t.cost;
      if (cost > u.move) continue;
      const k = key(x, y);
      if (!best.has(k) || cost < best.get(k).cost) {
        const node = { x, y, cost, prev: cur };
        best.set(k, node); queue.push(node);
      }
    }
  }
  // Cannot end on another unit.
  for (const [k, n] of [...best]) {
    const occ = unitAt(n.x, n.y);
    if (occ && occ !== u) best.delete(k);
  }
  return best;
}
function pathTo(node) {
  const path = [];
  for (let n = node; n; n = n.prev) path.unshift(n);
  return path;
}
function refreshReach() {
  G.reach = (G.sel && G.sel.side === "hero" && !G.sel.moved && !G.sel.acted && G.phase === "player")
    ? reachable(G.sel) : new Map();
}

// Effective weapon range: ranged units on a hill reach one tile further.
function rangeOf(u, x = u.x, y = u.y) {
  const hillBonus = u.range[1] > 1 && map().grid[y][x] === "H" ? 1 : 0;
  return [u.range[0], u.range[1] + hillBonus];
}
function canHitFrom(u, x, y, target, range = rangeOf(u, x, y)) {
  const d = Math.abs(x - target.x) + Math.abs(y - target.y);
  return d >= range[0] && d <= range[1];
}

// ---- combat ---------------------------------------------------------------
function forecast(att, def, opts = {}) {
  const t = terrainAt(def.x, def.y);
  const terrainDef = opts.ignoreTerrain ? 0 : t.def;
  const dmg = Math.max(1, Math.round((att.atk + (opts.bonusDmg || 0) - def.def - terrainDef - (def.braced ? 2 : 0)) * (opts.dmgScale || 1)));
  const flanked = G.units.some((o) => o.alive && o.side === att.side && o !== att && dist(o, def) === 1);
  const hillHit = att.range[1] > 1 && map().grid[att.y][att.x] === "H" ? 10 : 0;
  const hit = clamp(att.hit - (opts.ignoreTerrain ? 0 : t.avoid) + hillHit + (flanked ? 10 : 0), 30, 99);
  const crit = clamp(att.crit + (opts.critBonus || 0) + (att.critBuff || 0) +
    (flanked && att.cls === "rogue" ? 25 : flanked ? 8 : 0), 0, 95);
  let counter = null;
  if (!opts.noCounter && def.alive && canHitFrom(def, def.x, def.y, att)) {
    const c = forecast(def, att, { noCounter: true, dmgScale: 0.6 });
    counter = { dmg: c.dmg, hit: c.hit, crit: c.crit };
  }
  return { dmg, hit, crit, flanked, counter, lethal: dmg >= def.hp };
}

function addFloater(x, y, text, color = "#fff", big = false) {
  G.floaters.push({ x: x * TILE + TILE / 2, y: y * TILE + 14, text, color, big, life: SHOT ? 999 : 1.25, t: 0 });
}
function burst(x, y, color, n = 16, speed = 130) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, v = speed * (0.35 + rand() * 0.85);
    G.particles.push({
      x: x * TILE + TILE / 2, y: y * TILE + TILE / 2,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v - 55,
      life: 0.55 + rand() * 0.5, t: 0, color, r: 2 + rand() * 3.2,
    });
  }
}

function tween(dur, fn) {
  return new Promise((resolve) => G.tweens.push({ t: 0, dur: SHOT ? Math.min(dur, 0.03) : dur, fn, resolve }));
}
async function slideAlong(u, path) {
  u.preMove = { x: u.x, y: u.y };
  for (const node of path.slice(1)) {
    const sx = u.px, sy = u.py, tx = node.x * TILE + TILE / 2, ty = node.y * TILE + TILE / 2;
    Sfx.step();
    await tween(0.16, (k) => { u.px = sx + (tx - sx) * k; u.py = sy + (ty - sy) * k - Math.sin(k * Math.PI) * 5; });
    u.x = node.x; u.y = node.y;
  }
  u.px = u.x * TILE + TILE / 2; u.py = u.y * TILE + TILE / 2;
}

async function strike(att, def, opts = {}) {
  const f = forecast(att, def, opts);
  const dx = Math.sign(def.x - att.x), dy = Math.sign(def.y - att.y);
  if (att.range[1] === 1) { // melee lunge
    Sfx.swing();
    await tween(0.13, (k) => { const s = Math.sin(k * Math.PI) * 20; att.lungeX = dx * s; att.lungeY = dy * s; });
    att.lungeX = att.lungeY = 0;
  } else { // projectile trail
    att.cls === "archer" || att.cls === "husk" ? Sfx.bow() : Sfx.fire();
    const sx = att.px, sy = att.py - 18, tx = def.px, ty = def.py - 18;
    await tween(0.24, (k) => {
      G.particles.push({ x: sx + (tx - sx) * k, y: sy + (ty - sy) * k - Math.sin(k * Math.PI) * 26,
        vx: 0, vy: 0, life: 0.3, t: 0, color: CLASSES[att.cls].color, r: 3.4 });
    });
  }
  const roll = rand() * 100;
  if (roll > f.hit) {
    addFloater(def.x, def.y, "MISS", "#cfd8e8"); Sfx.miss();
    log(`${att.name} strikes at ${def.name} — <b>miss!</b> (${f.hit}% to hit)`);
    await sleep(320); return { hit: false, killed: false };
  }
  const isCrit = rand() * 100 < f.crit;
  const dmg = isCrit ? Math.round(f.dmg * 1.6) : f.dmg;
  def.hp = Math.max(0, def.hp - dmg); def.flash = 1;
  if (att.side === "hero") { G.stats.damage += dmg; if (isCrit) G.stats.crits++; }
  addFloater(def.x, def.y, (isCrit ? "CRIT " : "") + "-" + dmg, isCrit ? "#ffd24d" : "#ff8a7a", isCrit);
  burst(def.x, def.y, isCrit ? "#ffd24d" : "#e0524d", isCrit ? 26 : 15);
  G.shake = isCrit ? 6 : 3;
  isCrit ? Sfx.crit() : Sfx.hit();
  log(`${att.name} hits ${def.name} for <b>${dmg}</b>${isCrit ? " — critical!" : ""} (${def.hp}/${def.maxHp} HP)`,
      false, att.side === "hero" ? "good" : "bad");
  if (opts.stun && def.hp > 0) { def.stunned = true; addFloater(def.x, def.y, "STUNNED", "#b48ce8"); }
  await sleep(360);
  let killed = false;
  if (def.hp <= 0 && def.alive) { killed = true; await killUnit(def, att); }
  return { hit: true, killed, dmg };
}

async function killUnit(u, killer) {
  u.alive = false;
  burst(u.x, u.y, CLASSES[u.cls].color, 34, 170);
  addFloater(u.x, u.y, u.side === "hero" ? "FALLEN" : "SLAIN", u.side === "hero" ? "#ff9a94" : "#ffd24d", true);
  Sfx.death();
  if (u.side === "enemy") G.stats.kills++; else G.stats.lost++;
  log(`<b>${u.name}</b> ${u.side === "hero" ? "has fallen…" : "is slain!"}`, false, u.side === "hero" ? "bad" : "gold");
  if (G.sel === u) G.sel = heroes()[0] || null;
  await sleep(420);
  updateHud();
}

async function attack(att, def, opts = {}) {
  const res = await strike(att, def, opts);
  att.acted = true; att.moved = true; att.critBuff = 0;
  // Counterattack if the defender survived and can reach the attacker.
  if (!opts.noCounter && def.alive && att.alive && canHitFrom(def, def.x, def.y, att)) {
    log(`${def.name} counterattacks!`);
    await sleep(220);
    await strike(def, att, { noCounter: true, dmgScale: 0.6 });
  }
  updateHud();
  return res;
}

// ---- ember-abilities --------------------------------------------------------
// Returns the set of valid target tiles for the selected hero's ability.
function abilityTargets(u) {
  const out = new Set();
  if (!u || u.cd > 0 || u.acted) return out;
  if (u.cls === "knight") foesOf(u).filter((e) => dist(u, e) === 1).forEach((e) => out.add(key(e.x, e.y)));
  else if (u.cls === "archer") foesOf(u).filter((e) => canHitFrom(u, u.x, u.y, e, [2, rangeOf(u)[1] + 2]))
    .forEach((e) => out.add(key(e.x, e.y)));
  else if (u.cls === "mage") {
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++)
      if (Math.abs(x - u.x) + Math.abs(y - u.y) <= 3 && Math.abs(x - u.x) + Math.abs(y - u.y) >= 1) out.add(key(x, y));
  } else if (u.cls === "cleric") heroes().filter((h) => dist(u, h) <= 3).forEach((h) => out.add(key(h.x, h.y)));
  else if (u.cls === "rogue") {
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++)
      if (Math.abs(x - u.x) + Math.abs(y - u.y) <= 4 && !unitAt(x, y) && isFinite(terrainAt(x, y).cost)) out.add(key(x, y));
  }
  return out;
}

async function useAbility(u, x, y) {
  const ab = CLASSES[u.cls].ability;
  const target = unitAt(x, y);
  G.mode = "idle";
  if (u.cls === "knight" && target) {
    u.cd = ab.cd; log(`<span class="gold">${u.name} — ${ab.name}!</span>`);
    await attack(u, target, { bonusDmg: 6, stun: true });
  } else if (u.cls === "archer" && target) {
    u.cd = ab.cd; log(`<span class="gold">${u.name} — ${ab.name}!</span>`);
    await attack(u, target, { ignoreTerrain: true, noCounter: true });
  } else if (u.cls === "mage") {
    u.cd = ab.cd; u.acted = true; u.moved = true;
    log(`<span class="gold">${u.name} — ${ab.name}!</span>`);
    Sfx.fire(); G.shake = 7;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
      if (inBounds(x + dx, y + dy)) burst(x + dx, y + dy, dx || dy ? "#ff8a4d" : "#ffd24d", 14, 150);
    await sleep(300);
    for (const e of foesOf(u).filter((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.y - y) <= 1)) {
      const dmg = Math.max(1, 9 - Math.floor(e.def / 2));
      e.hp = Math.max(0, e.hp - dmg); e.flash = 1; G.stats.damage += dmg;
      addFloater(e.x, e.y, "-" + dmg, "#ffb04d", true);
      log(`The nova scorches ${e.name} for <b>${dmg}</b> (${e.hp}/${e.maxHp} HP)`, false, "good");
      if (e.hp <= 0) await killUnit(e, u);
    }
    await sleep(320);
  } else if (u.cls === "cleric" && target) {
    u.cd = ab.cd; u.acted = true; u.moved = true;
    const healed = Math.min(16, target.maxHp - target.hp);
    target.hp += healed; Sfx.heal();
    burst(target.x, target.y, "#9fe8a8", 22, 90);
    addFloater(target.x, target.y, "+" + healed + " HP", "#9fe8a8", true);
    log(`<span class="gold">${u.name} — ${ab.name}:</span> ${target.name} recovers <b>${healed}</b> HP.`, false, "good");
    await sleep(420);
  } else if (u.cls === "rogue") {
    u.cd = ab.cd; u.moved = true; u.critBuff = 30; // may still strike after blinking
    burst(u.x, u.y, "#b48ce8", 20, 110); Sfx.bow();
    u.x = x; u.y = y; u.px = x * TILE + TILE / 2; u.py = y * TILE + TILE / 2;
    burst(x, y, "#b48ce8", 20, 110);
    addFloater(x, y, "SHADOWSTEP", "#d3b8ff");
    log(`<span class="gold">${u.name} — ${ab.name}!</span> Next strike +30% crit.`);
    await sleep(300);
  }
  refreshReach(); updateHud();
  checkBattleEnd();
}

// ---- enemy AI ---------------------------------------------------------------
// Each foe scores every reachable tile × every hero it could hit from there
// (expected damage, kill bonus, finishing wounded heroes, good terrain),
// otherwise advances on the nearest hero and takes the best cover available.
async function enemyPhase() {
  G.phase = "enemy"; G.mode = "idle"; updateHud();
  log(`<span class="gold">— Turn ${G.turn}: the ash moves —</span>`);
  Sfx.turn();
  await sleep(650);
  const order = enemies().sort((a, b) => b.spd - a.spd);
  for (const e of order) {
    if (!e.alive || !heroes().length) continue;
    if (e.stunned) {
      e.stunned = false;
      addFloater(e.x, e.y, "STUNNED", "#b48ce8");
      log(`${e.name} is stunned and loses its turn.`, false, "good");
      await sleep(550); continue;
    }
    const reach = reachable(e);
    let best = null;
    for (const node of reach.values()) {
      const tDef = terrainAt(node.x, node.y).def;
      for (const h of heroes()) {
        if (!canHitFrom(e, node.x, node.y, h)) continue;
        const ghost = { ...e, x: node.x, y: node.y };
        const f = forecast(ghost, h);
        let score = f.dmg * f.hit / 100 + tDef * 1.6 - node.cost * 0.15;
        if (f.dmg >= h.hp) score += 40;                    // secure the kill
        score += (1 - h.hp / h.maxHp) * 5;                 // focus the wounded
        if (h.cls === "cleric") score += 2;                 // silence the healer
        if (!best || score > best.score) best = { node, target: h, score };
      }
    }
    if (best) {
      if (best.node.x !== e.x || best.node.y !== e.y) await slideAlong(e, pathTo(best.node));
      if (best.target.alive) await attack(e, best.target);
    } else {
      // Advance: minimise distance to the nearest hero, favour cover.
      let bestNode = null, bestScore = -Infinity;
      for (const node of reach.values()) {
        const nearest = Math.min(...heroes().map((h) => Math.abs(node.x - h.x) + Math.abs(node.y - h.y)));
        const score = -nearest * 3 + terrainAt(node.x, node.y).def * 1.4 + terrainAt(node.x, node.y).avoid * 0.04 - node.cost * 0.1;
        if (score > bestScore) { bestScore = score; bestNode = node; }
      }
      if (bestNode && (bestNode.x !== e.x || bestNode.y !== e.y)) await slideAlong(e, pathTo(bestNode));
      e.acted = true; e.moved = true;
      await sleep(180);
    }
    updateHud();
    if (checkBattleEnd()) return;
  }
  // New player turn.
  G.turn++; G.stats.turns++;
  G.phase = "player";
  for (const u of heroes()) {
    u.moved = false; u.acted = false; u.braced = false; u.preMove = null;
    if (u.cd > 0) u.cd--;
  }
  G.sel = heroes().find((u) => !u.acted) || heroes()[0] || null;
  if (G.sel) G.cursor = { x: G.sel.x, y: G.sel.y };
  refreshReach();
  log(`<span class="gold">— Turn ${G.turn}: your phase —</span>`);
  Sfx.turn();
  updateHud();
}

async function endTurn() {
  if (G.phase !== "player" || G.busy || G.screen !== "battle") return;
  G.busy = true;
  try { await enemyPhase(); } finally { G.busy = false; refreshReach(); updateHud(); }
}

// ---- battle end / campaign flow ----------------------------------------------
function checkBattleEnd() {
  if (G.screen !== "battle") return false;
  if (!enemies().length) { onVictory(); return true; }
  if (!heroes().length) { onDefeat(); return true; }
  return false;
}
function statGridHtml() {
  const s = G.stats;
  return `<div><b>${s.turns + G.turn}</b><span>TURNS</span></div>
          <div><b>${s.kills}</b><span>FOES SLAIN</span></div>
          <div><b>${s.damage}</b><span>DAMAGE DEALT</span></div>
          <div><b>${s.crits}</b><span>CRITICALS</span></div>
          <div><b>${s.lost}</b><span>HEROES FALLEN</span></div>`;
}
function onVictory() {
  G.screen = "over"; G.phase = "over"; Sfx.victory();
  // Carry hero HP forward; fallen heroes rekindle at half health.
  G.campaign.heroHp = {};
  for (const h of HEROES) {
    const u = G.units.find((o) => o.name === h.name);
    G.campaign.heroHp[h.name] = u && u.alive ? u.hp : Math.ceil(CLASSES[h.cls].hp / 2);
  }
  const last = G.mapIdx >= MAPS.length - 1;
  $("endTitle").textContent = last ? "THE EMBER ENDURES" : "VICTORY";
  $("endTag").textContent = last
    ? `Warlord Cindervane is ash. The valley road burns no more — five embers, still lit. (${DIFFICULTY[G.diff].label} · score ×${DIFFICULTY[G.diff].score})`
    : `${map().name} is won. The squad catches its breath before the next battle — choose how the ember grows.`;
  $("endStats").innerHTML = statGridHtml();
  const choices = $("endChoices");
  choices.innerHTML = "";
  const add = (label, sub, fn, primary) => {
    const b = document.createElement("button");
    if (primary) b.className = "primary";
    b.innerHTML = `${label}<small>${sub}</small>`;
    b.onclick = fn; choices.appendChild(b);
  };
  if (last) {
    add("Play Again", "a new campaign", () => { $("endScreen").classList.remove("show"); startCampaign(); }, true);
    add("Title Screen", "choose difficulty", () => { $("endScreen").classList.remove("show"); toTitle(); });
  } else {
    const next = () => { $("endScreen").classList.remove("show"); G.screen = "battle"; setupBattle(G.mapIdx + 1); Sfx.turn(); };
    add("Kindle the Wounded", "heal 60% of missing HP", () => {
      for (const n in G.campaign.heroHp) {
        const max = CLASSES[HEROES.find((h) => h.name === n).cls].hp + G.campaign.bonusHp;
        G.campaign.heroHp[n] += Math.round((max - G.campaign.heroHp[n]) * 0.6);
      } next();
    }, true);
    add("Forge the Ember", "+6 max HP for every hero", () => { G.campaign.bonusHp += 6; next(); });
    add("Sharpen the Flame", "+2 attack for every hero", () => { G.campaign.bonusAtk += 2; next(); });
  }
  $("endScreen").classList.add("show");
  updateHud();
}
function onDefeat() {
  G.screen = "over"; G.phase = "over"; Sfx.defeat();
  $("endTitle").textContent = "THE EMBER FADES";
  $("endTag").textContent = `The squad falls at ${map().name}. But embers can be rekindled — try the battle again.`;
  $("endStats").innerHTML = statGridHtml();
  const choices = $("endChoices");
  choices.innerHTML = "";
  const retry = document.createElement("button");
  retry.className = "primary"; retry.innerHTML = "Retry Battle<small>same squad, fresh attempt</small>";
  retry.onclick = () => {
    $("endScreen").classList.remove("show");
    G.campaign.heroHp = { ...G.snapshot };
    G.screen = "battle"; setupBattle(G.mapIdx);
  };
  const title = document.createElement("button");
  title.innerHTML = "Title Screen<small>choose difficulty</small>";
  title.onclick = () => { $("endScreen").classList.remove("show"); toTitle(); };
  choices.append(retry, title);
  $("endScreen").classList.add("show");
  updateHud();
}
function toTitle() {
  G.screen = "title"; G.campaign = { bonusHp: 0, bonusAtk: 0, heroHp: null };
  setupBattle(0);
  $("titleScreen").classList.add("show");
}

// ---- rendering ---------------------------------------------------------------
function drawTile(x, y, t) {
  const px = x * TILE, py = y * TILE, terr = TERRAIN[map().grid[y][x]];
  const g = ctx.createLinearGradient(px, py, px, py + TILE);
  g.addColorStop(0, terr.lite); g.addColorStop(1, terr.dark);
  ctx.fillStyle = g; ctx.fillRect(px, py, TILE, TILE);
  // speckles / grass
  for (let i = 0; i < 7; i++) {
    const sx = px + 6 + hash(x, y, i) * (TILE - 12), sy = py + 6 + hash(x, y, i + 20) * (TILE - 12);
    ctx.fillStyle = i % 2 ? "#00000022" : "#ffffff18";
    ctx.fillRect(sx, sy, 3, 2);
  }
  const kind = map().grid[y][x];
  ctx.save(); ctx.translate(px + TILE / 2, py + TILE / 2);
  if (kind === "F") { // emberwood pines
    for (const [ox, oy, s] of [[-16, 6, 1], [14, 10, 0.85], [0, -12, 1.1]]) {
      ctx.fillStyle = "#4a3220"; ctx.fillRect(ox - 2, oy + 8 * s, 4, 8 * s);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = ["#1e4028", "#265233", "#2e633c"][i];
        const w = (22 - i * 5) * s, top = oy - 22 * s + i * 9 * s;
        ctx.beginPath(); ctx.moveTo(ox - w / 2, top + 16 * s); ctx.lineTo(ox, top); ctx.lineTo(ox + w / 2, top + 16 * s); ctx.fill();
      }
      ctx.fillStyle = "#ffb04d"; // ember fruit glow
      ctx.beginPath(); ctx.arc(ox + 5 * s, oy - 2 * s, 2, 0, 7); ctx.fill();
    }
  } else if (kind === "H") { // contour rings + peak
    ctx.strokeStyle = "#00000030"; ctx.lineWidth = 2.5;
    for (const r of [26, 18, 10]) { ctx.beginPath(); ctx.ellipse(0, 8, r, r * 0.55, 0, 0, 7); ctx.stroke(); }
    ctx.fillStyle = "#a8946a";
    ctx.beginPath(); ctx.moveTo(-17, 12); ctx.lineTo(0, -20); ctx.lineTo(17, 12); ctx.fill();
    ctx.fillStyle = "#e8e2d2";
    ctx.beginPath(); ctx.moveTo(-6, -9); ctx.lineTo(0, -20); ctx.lineTo(6, -9); ctx.lineTo(0, -5); ctx.fill();
  } else if (kind === "W") { // animated river
    ctx.strokeStyle = "#bfe2ff88"; ctx.lineWidth = 2.4; ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      const wy = -18 + i * 18, ph = Math.sin(t * 1.6 + x * 1.3 + y + i * 2) * 5;
      ctx.beginPath(); ctx.moveTo(-24 + ph, wy); ctx.quadraticCurveTo(-8 + ph, wy - 5, 6 + ph, wy);
      ctx.quadraticCurveTo(16 + ph, wy + 4, 25 + ph, wy); ctx.stroke();
    }
  } else if (kind === "R") { // broken pillars
    for (const [ox, h] of [[-18, 26], [2, 36], [19, 20]]) {
      ctx.fillStyle = "#9a917f"; ctx.fillRect(ox - 6, 16 - h, 12, h);
      ctx.fillStyle = "#b3aa97"; ctx.fillRect(ox - 8, 12 - h, 16, 6);
      ctx.fillStyle = "#00000028"; ctx.fillRect(ox + 2, 16 - h, 4, h);
    }
    ctx.fillStyle = "#6e6658"; ctx.fillRect(-26, 14, 52, 6);
  } else if (kind === "A") { // ash + drifting embers
    ctx.fillStyle = "#00000030";
    ctx.beginPath(); ctx.ellipse(-10, 12, 18, 6, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(14, -8, 13, 5, 0, 0, 7); ctx.fill();
    for (let i = 0; i < 4; i++) {
      const ex = -24 + hash(x, y, i + 40) * 48, ey = 20 - ((t * 14 + hash(x, y, i + 50) * 44) % 44);
      ctx.fillStyle = `rgba(255,${140 + (i * 23) % 70},60,${0.55 + 0.4 * Math.sin(t * 5 + i)})`;
      ctx.beginPath(); ctx.arc(ex, ey, 1.9, 0, 7); ctx.fill();
    }
  } else { // meadow flowers
    for (let i = 0; i < 3; i++) {
      if (hash(x, y, i + 60) < 0.45) continue;
      const fx = -22 + hash(x, y, i + 61) * 44, fy = -20 + hash(x, y, i + 62) * 40;
      ctx.fillStyle = ["#ffd24d", "#f3e9d2", "#e88ac0"][i % 3];
      for (let p = 0; p < 4; p++) { ctx.beginPath(); ctx.arc(fx + Math.cos(p * 1.57) * 2.6, fy + Math.sin(p * 1.57) * 2.6, 2.2, 0, 7); ctx.fill(); }
      ctx.fillStyle = "#e8b34b"; ctx.beginPath(); ctx.arc(fx, fy, 1.6, 0, 7); ctx.fill();
    }
  }
  ctx.restore();
  ctx.strokeStyle = "#00000026"; ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}

function drawWeapon(c, weapon, s) {
  ctx.lineCap = "round";
  if (weapon === "sword" || weapon === "greatsword") {
    ctx.strokeStyle = "#dfe6f2"; ctx.lineWidth = 3.4 * s;
    ctx.beginPath(); ctx.moveTo(14 * s, 2 * s); ctx.lineTo(26 * s, -22 * s); ctx.stroke();
    ctx.strokeStyle = "#e8b34b"; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(9 * s, -2 * s); ctx.lineTo(18 * s, 6 * s); ctx.stroke();
  } else if (weapon === "axe" || weapon === "club") {
    ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 3.4 * s;
    ctx.beginPath(); ctx.moveTo(13 * s, 8 * s); ctx.lineTo(24 * s, -16 * s); ctx.stroke();
    ctx.fillStyle = weapon === "axe" ? "#c9d2e0" : "#5d4630";
    ctx.beginPath(); ctx.arc(26 * s, -18 * s, 8 * s, -1.2, 1.6); ctx.fill();
  } else if (weapon === "bow") {
    ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.arc(16 * s, -6 * s, 17 * s, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = "#f3e9d2aa"; ctx.lineWidth = 1.2 * s;
    ctx.beginPath(); ctx.moveTo(21 * s, -22 * s); ctx.lineTo(21 * s, 10 * s); ctx.stroke();
  } else if (weapon === "staff") {
    ctx.strokeStyle = "#5d4630"; ctx.lineWidth = 3.2 * s;
    ctx.beginPath(); ctx.moveTo(15 * s, 14 * s); ctx.lineTo(19 * s, -24 * s); ctx.stroke();
    const glow = ctx.createRadialGradient(19 * s, -27 * s, 1, 19 * s, -27 * s, 11 * s);
    glow.addColorStop(0, "#fff2c8"); glow.addColorStop(0.4, c.color); glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(19 * s, -27 * s, 11 * s, 0, 7); ctx.fill();
  } else if (weapon === "mace") {
    ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 3.2 * s;
    ctx.beginPath(); ctx.moveTo(13 * s, 8 * s); ctx.lineTo(23 * s, -13 * s); ctx.stroke();
    ctx.fillStyle = "#e8b34b"; ctx.beginPath(); ctx.arc(25 * s, -16 * s, 6.5 * s, 0, 7); ctx.fill();
  } else { // dagger
    ctx.strokeStyle = "#dfe6f2"; ctx.lineWidth = 2.8 * s;
    ctx.beginPath(); ctx.moveTo(14 * s, 4 * s); ctx.lineTo(24 * s, -10 * s); ctx.stroke();
  }
}

// Procedural chibi-style unit sprite, shared by board and portraits.
function drawFigure(c, weapon, s, opts = {}) {
  // cloak / body
  const body = ctx.createLinearGradient(0, -16 * s, 0, 22 * s);
  body.addColorStop(0, c.cloak); body.addColorStop(1, "#241d33");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-13 * s, 20 * s); ctx.quadraticCurveTo(-15 * s, -8 * s, -7 * s, -13 * s);
  ctx.lineTo(7 * s, -13 * s); ctx.quadraticCurveTo(15 * s, -8 * s, 13 * s, 20 * s);
  ctx.quadraticCurveTo(0, 25 * s, -13 * s, 20 * s); ctx.fill();
  // sash in class colour
  ctx.fillStyle = c.color;
  ctx.beginPath(); ctx.moveTo(-10 * s, 2 * s); ctx.lineTo(10 * s, -6 * s); ctx.lineTo(11 * s, 0); ctx.lineTo(-9 * s, 8 * s); ctx.fill();
  // head + hair
  ctx.fillStyle = c.skin; ctx.beginPath(); ctx.arc(0, -21 * s, 9.5 * s, 0, 7); ctx.fill();
  ctx.fillStyle = c.hair;
  ctx.beginPath(); ctx.arc(0, -24 * s, 9.8 * s, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillRect(-9.8 * s, -25 * s, 4 * s, 11 * s); ctx.fillRect(5.8 * s, -25 * s, 4 * s, 11 * s);
  // eyes
  ctx.fillStyle = "#1a1420";
  ctx.beginPath(); ctx.arc(-3.4 * s, -20 * s, 1.25 * s, 0, 7); ctx.arc(3.4 * s, -20 * s, 1.25 * s, 0, 7); ctx.fill();
  if (opts.hood) { // rogue / warlord hood rim
    ctx.strokeStyle = c.cloak; ctx.lineWidth = 4.5 * s;
    ctx.beginPath(); ctx.arc(0, -21 * s, 11.5 * s, Math.PI * 0.85, Math.PI * 2.15); ctx.stroke();
  }
  drawWeapon(c, weapon, s);
}

function drawUnit(u, t) {
  const c = CLASSES[u.cls], s = u.scale;
  const bob = u.acted ? 0 : Math.sin(t * 2.6 + u.x * 1.7 + u.y) * 1.6;
  const cx = u.px + u.lungeX, cy = u.py + u.lungeY;
  ctx.save();
  // ground shadow + team ring
  ctx.fillStyle = "#00000055";
  ctx.beginPath(); ctx.ellipse(u.px, u.py + 22 * s, 19 * s, 6.5 * s, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = u.side === "hero" ? "#e8b34b" : "#e0524d";
  ctx.lineWidth = G.sel === u ? 3.4 : 2.2;
  ctx.globalAlpha = u.acted && u.side === "hero" ? 0.35 : 0.95;
  ctx.beginPath(); ctx.ellipse(u.px, u.py + 22 * s, 20 * s, 7.5 * s, 0, 0, 7); ctx.stroke();
  ctx.globalAlpha = 1;
  if (G.sel === u && G.phase === "player") { // selection pulse
    ctx.strokeStyle = `rgba(255,210,77,${0.5 + 0.35 * Math.sin(t * 6)})`; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(u.px, u.py + 22 * s, 26 + Math.sin(t * 6) * 2.5, 10, 0, 0, 7); ctx.stroke();
  }
  ctx.translate(cx, cy + bob);
  if (u.acted && u.side === "hero") ctx.globalAlpha = 0.62;
  drawFigure(c, c.weapon, s, { hood: u.cls === "rogue" || u.cls === "warlord" });
  if (u.flash > 0) { // hit flash
    ctx.globalAlpha = u.flash * 0.75; ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(0, -6 * s, 21 * s, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  }
  ctx.restore();
  // name + HP bar
  const w = 46 * s, bx = u.px - w / 2, by = u.py - 46 * s;
  ctx.font = `bold ${u.cls === "warlord" ? 13 : 11.5}px Verdana`;
  ctx.textAlign = "center";
  ctx.lineWidth = 3.5; ctx.strokeStyle = "#0d0b12cc";
  ctx.strokeText(u.name, u.px, by - 3);
  ctx.fillStyle = u.side === "hero" ? "#ffe9b0" : "#ffc4bd";
  ctx.fillText(u.name, u.px, by - 3);
  ctx.fillStyle = "#0d0b12d9"; ctx.fillRect(bx - 1, by, w + 2, 7);
  const frac = clamp(u.hp / u.maxHp, 0, 1);
  ctx.fillStyle = frac > 0.5 ? "#6fce7e" : frac > 0.25 ? "#e8b34b" : "#e0524d";
  ctx.fillRect(bx, by + 1, w * frac, 5);
  // status pips
  let pip = "";
  if (u.stunned) pip += "✦";
  if (u.braced) pip += "🛡";
  if (u.cd > 0 && u.side === "hero") pip += "◷" + u.cd;
  if (pip) {
    ctx.font = "11px Verdana"; ctx.strokeText(pip, u.px + w / 2 + 9, by + 6);
    ctx.fillStyle = "#d3b8ff"; ctx.fillText(pip, u.px + w / 2 + 9, by + 6);
  }
}

function drawHighlights(t) {
  const sel = G.sel;
  if (G.screen !== "battle" || G.phase !== "player" || !sel || sel.side !== "hero") return;
  if (G.mode === "ability") {
    for (const k of abilityTargets(sel)) {
      const [x, y] = k.split(",").map(Number);
      ctx.fillStyle = sel.cls === "cleric" ? "#6fce7e55" : "#b48ce866";
      ctx.fillRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = sel.cls === "cleric" ? "#6fce7e" : "#d3b8ff"; ctx.lineWidth = 2;
      ctx.strokeRect(x * TILE + 3, y * TILE + 3, TILE - 6, TILE - 6);
    }
    // AoE preview for the mage
    if (sel.cls === "mage" && G.hover) {
      ctx.fillStyle = "#ff8a4d44";
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = G.hover.x + dx, y = G.hover.y + dy;
        if (inBounds(x, y)) ctx.fillRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4);
      }
    }
    return;
  }
  // movement range
  for (const node of G.reach.values()) {
    if (node.x === sel.x && node.y === sel.y) continue;
    ctx.fillStyle = "rgba(64,156,255,0.42)";
    ctx.fillRect(node.x * TILE + 2, node.y * TILE + 2, TILE - 4, TILE - 4);
    ctx.fillStyle = "rgba(190,225,255,0.85)";
    ctx.beginPath(); ctx.arc(node.x * TILE + TILE / 2, node.y * TILE + TILE / 2, 4.2, 0, 7); ctx.fill();
  }
  // path preview to hovered tile
  if (G.hover && G.reach.has(key(G.hover.x, G.hover.y))) {
    const path = pathTo(G.reach.get(key(G.hover.x, G.hover.y)));
    ctx.strokeStyle = "#ffe9b0"; ctx.lineWidth = 3.4; ctx.setLineDash([7, 6]); ctx.lineCap = "round";
    ctx.beginPath();
    path.forEach((n, i) => { const px = n.x * TILE + TILE / 2, py = n.y * TILE + TILE / 2; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke(); ctx.setLineDash([]);
    // foes hittable from the hovered tile
    for (const e of enemies()) if (canHitFrom(sel, G.hover.x, G.hover.y, e)) markTarget(e, t);
  }
  // foes hittable right now
  if (!sel.acted) for (const e of enemies()) if (canHitFrom(sel, sel.x, sel.y, e)) markTarget(e, t);
}
function markTarget(e, t) {
  ctx.strokeStyle = `rgba(255,90,80,${0.75 + 0.25 * Math.sin(t * 7)})`; ctx.lineWidth = 3;
  const px = e.x * TILE, py = e.y * TILE, L = 15;
  for (const [cx, cy, sx, sy] of [[px + 4, py + 4, 1, 1], [px + TILE - 4, py + 4, -1, 1], [px + 4, py + TILE - 4, 1, -1], [px + TILE - 4, py + TILE - 4, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(cx + sx * L, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * L); ctx.stroke();
  }
}

function draw(t) {
  ctx.save();
  if (G.shake > 0.2) ctx.translate((rand() - 0.5) * G.shake, (rand() - 0.5) * G.shake);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTile(x, y, t);
  drawHighlights(t);
  // hover / keyboard cursor
  const cur = G.hover || G.cursor;
  if (cur && G.screen === "battle") {
    ctx.strokeStyle = "#ffffffcc"; ctx.lineWidth = 2.2; ctx.setLineDash([6, 5]);
    ctx.strokeRect(cur.x * TILE + 3, cur.y * TILE + 3, TILE - 6, TILE - 6);
    ctx.setLineDash([]);
  }
  [...G.units].filter((u) => u.alive).sort((a, b) => a.py - b.py).forEach((u) => drawUnit(u, t));
  // particles
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // floating combat text
  ctx.textAlign = "center";
  for (const f of G.floaters) {
    ctx.globalAlpha = clamp(1.6 - f.t / f.life, 0, 1);
    ctx.font = `bold ${f.big ? 25 : 18}px Verdana`;
    ctx.lineWidth = 4.5; ctx.strokeStyle = "#0d0b12dd";
    const y = f.y - f.t * 34;
    ctx.strokeText(f.text, f.x, y); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // vignette
  const v = ctx.createRadialGradient(432, 324, 330, 432, 324, 640);
  v.addColorStop(0, "transparent"); v.addColorStop(1, "rgba(8,5,14,0.42)");
  ctx.fillStyle = v; ctx.fillRect(0, 0, canvas.width, canvas.height);
}

// ---- HUD ----------------------------------------------------------------------
function log(html, clear = false, cls = "") {
  const el = $("log");
  if (clear) el.innerHTML = "";
  const div = document.createElement("div");
  if (cls) div.className = cls;
  div.innerHTML = html;
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

function drawPortrait(cv, cls) {
  const c = CLASSES[cls], g = cv.getContext("2d");
  const w = cv.width, h = cv.height;
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#33264d"); bg.addColorStop(1, "#14101d");
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = c.color + "33";
  g.beginPath(); g.arc(w / 2, h * 0.42, w * 0.42, 0, 7); g.fill();
  const main = ctx; // drawFigure paints on the shared ctx; swap temporarily
  // (canvas 2d contexts are independent objects — rebind via a shim)
  drawFigureOn(g, c, w / 2, h * 0.78, w / 62);
  g.strokeStyle = c.color; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3);
  void main;
}
// drawFigure uses the global ctx; this variant targets any context by
// temporarily pointing the module-level binding at it.
function drawFigureOn(g, c, cx, cy, s) {
  const saved = ctx;
  // eslint-disable-next-line no-global-assign
  ctx = g;
  g.save(); g.translate(cx, cy);
  drawFigure(c, c.weapon, s, { hood: c.weapon === "dagger" });
  g.restore();
  ctx = saved;
}

function updateHud() {
  $("mapChip").innerHTML = `Battle <b>${G.mapIdx + 1} / 3</b> · ${map().name}`;
  $("turnChip").innerHTML = `Turn <b>${G.turn}</b>`;
  $("phaseChip").innerHTML = G.phase === "player" ? "<b>Your phase</b>"
    : G.phase === "enemy" ? "<b style='color:#ff9a94'>Enemy phase</b>" : "<b>Battle over</b>";
  $("objective").textContent = "⚑ " + map().objective;
  // initiative queue: living units by speed, heroes gold-ringed
  const queue = [...G.units].filter((u) => u.alive).sort((a, b) => b.spd - a.spd || (a.side === "hero" ? -1 : 1));
  $("queue").innerHTML = queue.map((u) => {
    const done = u.side === "hero" && u.acted;
    return `<span class="q ${u.side === "enemy" ? "enemy" : ""} ${done ? "done" : ""} ${G.sel === u ? "sel" : ""}" title="${u.name} · ${CLASSES[u.cls].label} · SPD ${u.spd}">
      <span class="dot" style="background:${CLASSES[u.cls].color}">${u.name[0]}</span>${u.name} · ${u.hp}</span>`;
  }).join("");
  const u = G.sel;
  if (u) {
    const c = CLASSES[u.cls];
    $("unitName").textContent = u.name + (u.stunned ? " ✦" : "");
    $("unitClass").textContent = `${c.label} · ${u.side === "hero" ? "Ember squad" : "Ashen Court"}` +
      (u.side === "hero" && u.acted ? " · done" : u.side === "hero" && u.moved ? " · moved" : "");
    const bar = $("hpBar");
    bar.className = "bar" + (u.side === "enemy" ? " enemy" : "");
    bar.querySelector("i").style.width = clamp(u.hp / u.maxHp * 100, 0, 100) + "%";
    bar.querySelector("span").textContent = `${u.hp} / ${u.maxHp} HP`;
    const [rMin, rMax] = rangeOf(u);
    $("unitStats").innerHTML =
      `<div><b>${u.atk}</b>ATK</div><div><b>${u.def}</b>DEF</div><div><b>${u.move}</b>MOVE</div>` +
      `<div><b>${rMin}–${rMax}</b>RANGE</div><div><b>${u.hit}%</b>HIT</div><div><b>${u.crit + u.critBuff}%</b>CRIT</div>` +
      `<div><b>${u.spd}</b>SPD</div><div><b>${u.cd > 0 ? u.cd + "t" : "ready"}</b>ABILITY</div>`;
    drawPortrait($("portrait"), u.cls);
  }
  updateTerrainInfo();
  updateButtons();
  updateForecast();
}

function updateTerrainInfo() {
  const t = G.hover || (G.sel && { x: G.sel.x, y: G.sel.y });
  if (!t) { $("terrainInfo").textContent = ""; return; }
  const terr = terrainAt(t.x, t.y), occ = unitAt(t.x, t.y);
  $("terrainInfo").textContent =
    `${terr.name}` + (isFinite(terr.cost) ? ` · move ${terr.cost}` : " · impassable") +
    (terr.def ? ` · +${terr.def} def` : "") + (terr.avoid ? ` · ${terr.avoid}% avoid` : "") +
    (map().grid[t.y][t.x] === "H" ? " · ranged +1 range" : "") +
    (occ ? ` — ${occ.name} (${occ.hp}/${occ.maxHp})` : "");
}

function updateButtons() {
  const u = G.sel, mine = G.phase === "player" && !G.busy && G.screen === "battle";
  const ab = u && CLASSES[u.cls].ability;
  const abBtn = $("abilityBtn");
  if (u && u.side === "hero" && ab) {
    abBtn.innerHTML = `${ab.name}<small>${u.cd > 0 ? "ready in " + u.cd + " turns" : ab.desc}</small>`;
    abBtn.disabled = !(mine && !u.acted && u.cd === 0 && abilityTargets(u).size > 0);
    abBtn.classList.toggle("primary", G.mode === "ability");
  } else { abBtn.innerHTML = "Ability<small>select a hero</small>"; abBtn.disabled = true; }
  $("waitBtn").disabled = !(mine && u && u.side === "hero" && !u.acted);
  $("undoBtn").disabled = !(mine && u && u.side === "hero" && u.moved && !u.acted && u.preMove);
  $("endBtn").disabled = !mine;
}

function updateForecast() {
  const box = $("forecast"), sel = G.sel, hov = G.hover && unitAt(G.hover.x, G.hover.y);
  let html = "";
  if (sel && sel.side === "hero" && !sel.acted && G.phase === "player" && hov && hov.side === "enemy") {
    if (G.mode === "ability" && sel.cls === "mage") {
      html = `<div class="vs">✦ Ember Nova ✦</div>
        <div class="row"><span>Blast (3×3)</span><b>9 fire dmg</b></div>
        <div class="row"><span>Foes caught</span><b>${enemies().filter((e) => Math.abs(e.x - G.hover.x) <= 1 && Math.abs(e.y - G.hover.y) <= 1).length}</b></div>`;
    } else if (canHitFrom(sel, sel.x, sel.y, hov) ||
               (G.mode === "ability" && abilityTargets(sel).has(key(hov.x, hov.y)))) {
      const opts = G.mode === "ability"
        ? sel.cls === "knight" ? { bonusDmg: 6, stun: true }
        : sel.cls === "archer" ? { ignoreTerrain: true, noCounter: true } : {}
        : {};
      const f = forecast(sel, hov, opts);
      html = `<div class="vs">${sel.name} ⚔ ${hov.name}</div>
        <div class="row"><span>Damage</span><b>${f.dmg}${f.lethal ? " — lethal!" : ""}</b></div>
        <div class="row"><span>Hit / Crit</span><b>${f.hit}% / ${f.crit}%</b></div>
        ${f.flanked ? `<div class="row"><span>Flanking</span><b>+10% hit</b></div>` : ""}
        <div class="row"><span>${hov.name} HP</span><b>${hov.hp} → ${Math.max(0, hov.hp - f.dmg)}</b></div>
        ${f.counter ? `<div class="row"><span>Counter</span><b>${f.counter.dmg} dmg · ${f.counter.hit}%</b></div>`
                     : `<div class="row"><span>Counter</span><b>none</b></div>`}`;
    }
  } else if (sel && sel.side === "hero" && G.mode === "ability" && sel.cls === "mage" && G.hover) {
    const caught = enemies().filter((e) => Math.abs(e.x - G.hover.x) <= 1 && Math.abs(e.y - G.hover.y) <= 1);
    html = `<div class="vs">✦ Ember Nova ✦</div>
      <div class="row"><span>Blast (3×3)</span><b>9 fire dmg</b></div>
      <div class="row"><span>Foes caught</span><b>${caught.length ? caught.map((e) => e.name).join(", ") : "none"}</b></div>`;
  } else if (sel && sel.side === "hero" && G.mode === "ability" && sel.cls === "cleric" && hov && hov.side === "hero") {
    html = `<div class="vs">✦ Kindled Mend ✦</div>
      <div class="row"><span>${hov.name}</span><b>${hov.hp} → ${Math.min(hov.maxHp, hov.hp + 16)} HP</b></div>`;
  }
  box.style.display = html ? "block" : "none";
  if (html) $("forecastBody").innerHTML = html;
}

// ---- input ----------------------------------------------------------------------
function select(u) {
  G.sel = u; G.mode = "idle";
  if (u) { G.cursor = { x: u.x, y: u.y }; Sfx.select(); }
  refreshReach(); updateHud();
}
function nextHero() {
  const ready = heroes().filter((u) => !u.acted);
  if (!ready.length) return;
  const i = ready.indexOf(G.sel);
  select(ready[(i + 1) % ready.length]);
}

async function handleTile(x, y) {
  if (G.screen !== "battle" || G.phase !== "player" || G.busy) return;
  const occ = unitAt(x, y), sel = G.sel;
  if (G.mode === "ability" && sel && abilityTargets(sel).has(key(x, y))) {
    G.busy = true;
    try { await useAbility(sel, x, y); } finally { G.busy = false; }
    afterAction(); return;
  }
  if (occ && occ.side === "hero") { select(occ); return; }
  if (sel && sel.side === "hero" && !sel.acted && occ && occ.side === "enemy" &&
      canHitFrom(sel, sel.x, sel.y, occ)) {
    G.busy = true;
    try { await attack(sel, occ); } finally { G.busy = false; }
    afterAction(); return;
  }
  if (sel && sel.side === "hero" && !sel.moved && !sel.acted && G.reach.has(key(x, y)) &&
      !(x === sel.x && y === sel.y)) {
    G.busy = true;
    try { await slideAlong(sel, pathTo(G.reach.get(key(x, y)))); } finally { G.busy = false; }
    sel.moved = true; G.cursor = { x, y };
    refreshReach(); updateHud();
    return;
  }
  if (occ) select(occ); // inspect an enemy
}
function afterAction() {
  refreshReach(); updateHud();
  if (checkBattleEnd()) return;
  if (G.sel && G.sel.acted) {
    const next = heroes().find((u) => !u.acted);
    if (next) select(next);
    else log(`All heroes have acted — press <b>End Turn</b> (E).`, false, "gold");
  }
}

function tileFromEvent(ev) {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((ev.clientX - r.left) / r.width * COLS);
  const y = Math.floor((ev.clientY - r.top) / r.height * ROWS);
  return inBounds(x, y) ? { x, y } : null;
}
canvas.addEventListener("mousemove", (ev) => {
  G.hover = tileFromEvent(ev);
  if (G.hover) G.cursor = { ...G.hover };
  updateTerrainInfo(); updateForecast();
});
canvas.addEventListener("mouseleave", () => { G.hover = null; updateTerrainInfo(); updateForecast(); });
canvas.addEventListener("click", (ev) => { const t = tileFromEvent(ev); if (t) handleTile(t.x, t.y); });
canvas.addEventListener("contextmenu", (ev) => { ev.preventDefault(); G.mode = "idle"; updateHud(); });

$("abilityBtn").onclick = () => {
  if (!G.sel) return;
  G.mode = G.mode === "ability" ? "idle" : "ability";
  if (G.mode === "ability") log(`Choose a target for <b>${CLASSES[G.sel.cls].ability.name}</b> (Esc to cancel).`);
  Sfx.select(); updateHud();
};
$("waitBtn").onclick = () => {
  const u = G.sel;
  if (!u || u.acted || G.busy) return;
  u.braced = true; u.acted = true; u.moved = true;
  addFloater(u.x, u.y, "BRACED +2 DEF", "#bfe2ff");
  log(`${u.name} waits, braced (+2 defence).`);
  Sfx.select(); afterAction();
};
$("undoBtn").onclick = () => {
  const u = G.sel;
  if (!u || !u.preMove || u.acted || G.busy) return;
  u.x = u.preMove.x; u.y = u.preMove.y; u.preMove = null; u.moved = false;
  u.px = u.x * TILE + TILE / 2; u.py = u.y * TILE + TILE / 2;
  log(`${u.name} steps back.`);
  refreshReach(); updateHud();
};
$("endBtn").onclick = endTurn;
$("muteBtn").onclick = () => { $("muteBtn").textContent = "Sound: " + (Sfx.toggle() ? "off" : "on"); };
$("startBtn").onclick = startCampaign;
$("diffRow").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-diff]");
  if (!b) return;
  G.diff = b.dataset.diff;
  [...$("diffRow").children].forEach((c) => c.classList.toggle("on", c === b));
  Sfx.select();
});

document.addEventListener("keydown", (ev) => {
  const k = ev.key.toLowerCase();
  if (k === "m") { $("muteBtn").click(); return; }
  if (G.screen === "title" && (k === "enter" || k === " ")) { startCampaign(); return; }
  if (G.screen !== "battle") return;
  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: null, arrowright: [1, 0], d: [1, 0] };
  if (k === "tab") { ev.preventDefault(); nextHero(); }
  else if (k === "e") endTurn();
  else if (k === "u") $("undoBtn").click();
  else if (k === "escape") { G.mode = "idle"; updateHud(); }
  else if (k === "a") $("abilityBtn").click();
  else if (k === "enter" || k === " ") { ev.preventDefault(); handleTile(G.cursor.x, G.cursor.y); }
  else if (moves[k]) {
    ev.preventDefault();
    G.cursor.x = clamp(G.cursor.x + moves[k][0], 0, COLS - 1);
    G.cursor.y = clamp(G.cursor.y + moves[k][1], 0, ROWS - 1);
    G.hover = { ...G.cursor };
    updateTerrainInfo(); updateForecast();
  }
});

// ---- main loop --------------------------------------------------------------------
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  for (const tw of [...G.tweens]) {
    tw.t += dt;
    tw.fn(clamp(tw.t / tw.dur, 0, 1));
    if (tw.t >= tw.dur) { G.tweens.splice(G.tweens.indexOf(tw), 1); tw.resolve(); }
  }
  for (const p of G.particles) { if (SHOT) break; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; }
  G.particles = G.particles.filter((p) => p.t < p.life);
  if (!SHOT) for (const f of G.floaters) f.t += dt;
  G.floaters = G.floaters.filter((f) => f.t < f.life);
  for (const u of G.units) if (u.flash > 0) u.flash = Math.max(0, u.flash - dt * 3.2);
  G.shake *= Math.pow(0.0018, dt); if (G.shake < 0.05) G.shake = 0;
  draw(now / 1000);
  requestAnimationFrame(frame);
}

// ---- title squad cards + screenshot demo scenes ----------------------------------
// ?shot=title|battle|combat|victory stages a deterministic, rich scene so the
// repository screenshots are real renders of this exact code.
function buildTitleCards() {
  const row = $("squadRow");
  for (const h of HEROES) {
    const card = document.createElement("div");
    card.className = "heroCard";
    card.innerHTML = `<canvas width="112" height="132"></canvas>
      <div class="hn">${h.name}</div><div class="hc">${CLASSES[h.cls].label}</div>`;
    row.appendChild(card);
    drawPortrait(card.querySelector("canvas"), h.cls);
  }
}
function place(name, x, y, hp) {
  const u = G.units.find((o) => o.name === name && o.alive) || G.units.find((o) => o.name === name);
  if (!u) return null;
  u.x = x; u.y = y; u.px = x * TILE + TILE / 2; u.py = y * TILE + TILE / 2;
  if (hp != null) u.hp = hp;
  return u;
}
function stageShot(kind) {
  G.diff = "standard";
  if (kind === "title") { setupBattle(0); return; }
  G.screen = "battle"; G.started = true;
  $("titleScreen").classList.remove("show");
  $("log").innerHTML = "";
  if (kind === "battle") {
    setupBattle(1); G.turn = 3;
    place("Kael", 3, 4, 27); place("Lyra", 1, 3, 24); place("Mira", 2, 5, 18);
    place("Sana", 1, 6, 26); place("Vex", 4, 3, 21);
    // reposition foes into a readable mid-battle line
    const foes = enemies();
    [[5, 3, 19], [6, 5, 26], [8, 2, 20], [7, 4, 14], [9, 4, 33], [10, 6, 20]]
      .forEach(([x, y, hp], i) => { if (foes[i]) { foes[i].x = x; foes[i].y = y; foes[i].px = x * TILE + 36; foes[i].py = y * TILE + 36; foes[i].hp = hp; } });
    log(`<span class="gold">— Turn 3: your phase —</span>`);
    log(`Kael hits Raider for <b>8</b> (19/24 HP)`, false, "good");
    log(`Lyra on the hill: range 2–4, +10% hit.`);
    G.sel = G.units.find((u) => u.name === "Lyra");
    G.hover = { x: 5, y: 3 }; G.cursor = { x: 5, y: 3 };
    refreshReach(); updateHud();
  } else if (kind === "combat") {
    setupBattle(1); G.turn = 4;
    place("Kael", 5, 4, 22); place("Lyra", 2, 3, 24); place("Mira", 3, 5, 18);
    place("Sana", 2, 6, 26); place("Vex", 5, 2, 17);
    const foes = enemies();
    [[6, 4, 21], [7, 3, 12], [8, 2, 20], [7, 5, 14], [9, 4, 33], [10, 6, 20]]
      .forEach(([x, y, hp], i) => { if (foes[i]) { foes[i].x = x; foes[i].y = y; foes[i].px = x * TILE + 36; foes[i].py = y * TILE + 36; foes[i].hp = hp; } });
    const kael = G.units.find((u) => u.name === "Kael");
    kael.moved = true; kael.preMove = { x: 4, y: 4 };
    G.sel = kael; G.hover = { x: 6, y: 4 }; G.cursor = { x: 6, y: 4 };
    log(`<span class="gold">— Turn 4: your phase —</span>`);
    log(`Vex strikes from the flank — <b>CRIT 14</b>!`, false, "good");
    log(`Sana's Kindled Mend restores <b>16</b> HP to Kael.`, false, "good");
    addFloater(7, 3, "CRIT -14", "#ffd24d", true);
    addFloater(5, 4, "+16 HP", "#9fe8a8", true);
    burst(7, 3, "#ffd24d", 22, 140); burst(5, 4, "#9fe8a8", 18, 90);
    G.particles.forEach((p) => { p.life = 999; p.vx *= 0.12; p.vy *= 0.12; });
    refreshReach(); updateHud();
  } else if (kind === "victory") {
    setupBattle(1); G.turn = 6;
    G.stats = { damage: 148, kills: 11, lost: 0, turns: 9, crits: 4 };
    place("Kael", 7, 4, 19); place("Lyra", 5, 2, 15); place("Mira", 5, 6, 11);
    place("Sana", 6, 5, 20); place("Vex", 8, 3, 13);
    enemies().forEach((e) => { e.alive = false; });
    log(`<span class="gold">The ambush is broken!</span>`);
    G.screen = "battle"; // onVictory flips it to "over"
    onVictory();
  }
}

buildTitleCards();
if (SHOT) stageShot(SHOT);
else setupBattle(0);
updateHud();
requestAnimationFrame(frame);
