/* ===================================================================
   CASTAWAY — Survival Island
   A complete 3D survival game in vanilla JavaScript + Three.js (r128).
   Everything (terrain, trees, animals, sounds) is generated procedurally.
   =================================================================== */
(function () {
'use strict';

const $ = (id) => document.getElementById(id);

if (typeof THREE === 'undefined') {
  const lt = $('loading-text');
  if (lt) lt.textContent = 'Could not load the Three.js library. Please check your internet connection and reload the page.';
  return;
}

/* ===================================================================
   1. UTILITIES
   =================================================================== */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(seed) {
  const r = mulberry32(seed);
  const perm = new Uint8Array(512), g = new Float32Array(256), p = [];
  for (let i = 0; i < 256; i++) { p.push(i); g[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return function (x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const X = xi & 255, Y = yi & 255;
    const a = g[perm[perm[X] + Y]], b = g[perm[perm[X + 1] + Y]];
    const c = g[perm[perm[X] + Y + 1]], d = g[perm[perm[X + 1] + Y + 1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
function fbm(n, x, y, oct) {
  let a = 0.5, f = 1, s = 0, t = 0;
  for (let i = 0; i < oct; i++) { s += n(x * f, y * f) * a; t += a; a *= 0.5; f *= 2.03; }
  return s / t;
}

function notify(text, type) {
  const box = $('notes'); if (!box) return;
  const d = document.createElement('div');
  d.className = 'note ' + (type || 'info'); d.textContent = text;
  box.appendChild(d);
  while (box.children.length > 6) box.removeChild(box.firstChild);
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 520); }, 3800);
}

/* ===================================================================
   2. GAME DATA
   =================================================================== */
const SIZE = 460, RES = 230, CELL = SIZE / RES, HALF = SIZE / 2;
const WORLD_SEED = 20261206;
const DAY_LEN = 600;               // real seconds for a full 24h day
const INV_SIZE = 24, HOTBAR = 6;
const SAVE_KEY = 'castaway_island_save_v1', SET_KEY = 'castaway_island_settings_v1';

const ITEMS = {
  stick:     { name: 'Stick', icon: '🥢', stack: 50, fuel: 25, desc: 'A dry stick. Used to craft tools. Burns briefly as campfire fuel.' },
  stone:     { name: 'Stone', icon: '🪨', stack: 50, desc: 'A hard stone. Needed for tools and stone upgrades.' },
  wood:      { name: 'Wood Log', icon: '🪵', stack: 50, fuel: 90, desc: 'Chopped timber. Used for building. Burns well in a campfire.' },
  palm_leaf: { name: 'Palm Leaf', icon: '🌿', stack: 50, desc: 'A wide leaf for flasks and thatched roofs.' },
  vine:      { name: 'Vine', icon: '🧵', stack: 50, desc: 'Tough jungle vine used to lash things together.' },
  hide:      { name: 'Animal Hide', icon: '🧶', stack: 30, desc: 'Tough hide from a hunted animal. Used to reinforce chests and shelters.' },
  coconut:   { name: 'Coconut', icon: '🥥', stack: 20, food: { hunger: 6, thirst: 22 }, desc: 'Sweet water and flesh. +6 food, +22 water.' },
  banana:    { name: 'Banana', icon: '🍌', stack: 20, food: { hunger: 14, thirst: 4 }, desc: 'A ripe jungle banana. +14 food, +4 water.' },
  berry:     { name: 'Wild Berries', icon: '🫐', stack: 30, food: { hunger: 7, thirst: 3 }, desc: 'A handful of sweet berries. +7 food, +3 water.' },
  aloe:      { name: 'Aloe Vera', icon: '🪴', stack: 10, food: { health: 25 }, desc: 'Healing plant gel. Restores 25 health.' },
  raw_meat:  { name: 'Raw Meat', icon: '🥩', stack: 20, food: { hunger: 12, health: -10 }, cook: 'cooked_meat', desc: 'Eating it raw will make you sick. Cook it on a campfire!' },
  cooked_meat:{ name: 'Cooked Meat', icon: '🍖', stack: 20, food: { hunger: 40, health: 8 }, desc: 'Hearty roast meat. +40 food, +8 health.' },
  raw_fish:  { name: 'Raw Fish', icon: '🐟', stack: 20, food: { hunger: 8, health: -6 }, cook: 'cooked_fish', desc: 'Fresh from the water. Better cooked.' },
  cooked_fish:{ name: 'Cooked Fish', icon: '🍤', stack: 20, food: { hunger: 28, health: 5 }, desc: 'Grilled fish. +28 food, +5 health.' },
  flask_empty:{ name: 'Water Flask', icon: '🍶', stack: 5, desc: 'Empty flask. Face a river or lake and press LMB to fill it with clean water.' },
  flask_full: { name: 'Flask of Water', icon: '💧', stack: 5, food: { thirst: 45, returns: 'flask_empty' }, desc: 'Clean fresh water. +45 water.' },
  axe:       { name: 'Stone Axe', icon: '🪓', stack: 1, tool: 'axe', dur: 60, dmg: 9, range: 2.5, cd: 0.55, chop: 3, desc: 'Chops trees and fights back. Damage 9.' },
  spear:     { name: 'Wooden Spear', icon: '🔱', stack: 1, tool: 'spear', dur: 45, dmg: 17, range: 3.5, cd: 0.72, chop: 1, desc: 'Long reach, high damage. Great for hunting. Damage 17.' },
  rod:       { name: 'Fishing Rod', icon: '🎣', stack: 1, tool: 'rod', dur: 35, desc: 'Face water and press LMB to cast. Press again when the fish bites.' },
  campfire:  { name: 'Campfire', icon: '🔥', stack: 5, place: 'campfire', desc: 'Place it, add fuel, cook food and scare off predators.' },
  wall:      { name: 'Wooden Wall', icon: '🧱', stack: 20, place: 'wall', desc: 'Blueprint: a 2 m wall. R rotates. Upgradeable.' },
  floor:     { name: 'Wooden Floor', icon: '🟫', stack: 20, place: 'floor', desc: 'Blueprint: a 2×2 m floor platform. Upgradeable.' },
  shelter:   { name: 'Shelter', icon: '🛖', stack: 3, place: 'shelter', desc: 'Blueprint: a 4×4 m hut with a bed. Sleep through the night inside!' },
  chest:     { name: 'Storage Chest', icon: '🧰', stack: 5, place: 'chest', desc: 'Blueprint: stores up to 12 stacks of items.' },
};

const RECIPES = [
  { id: 'axe',      cat: 'Tools',    out: 'axe',        n: 1, cost: { stick: 3, stone: 2, vine: 1 } },
  { id: 'spear',    cat: 'Tools',    out: 'spear',      n: 1, cost: { stick: 3, stone: 1, vine: 1 } },
  { id: 'rod',      cat: 'Tools',    out: 'rod',        n: 1, cost: { stick: 3, vine: 2, stone: 1 } },
  { id: 'flask',    cat: 'Survival', out: 'flask_empty', n: 1, cost: { palm_leaf: 3, vine: 2 } },
  { id: 'campfire', cat: 'Survival', out: 'campfire',   n: 1, cost: { stick: 6, stone: 4 } },
  { id: 'wall',     cat: 'Building', out: 'wall',       n: 2, cost: { wood: 4, vine: 1 } },
  { id: 'floor',    cat: 'Building', out: 'floor',      n: 1, cost: { wood: 4 } },
  { id: 'shelter',  cat: 'Building', out: 'shelter',    n: 1, cost: { wood: 12, palm_leaf: 8, vine: 4 } },
  { id: 'chest',    cat: 'Building', out: 'chest',      n: 1, cost: { wood: 8, vine: 2 } },
];

const STRUCTS = {
  wall:     { name: 'Wall',    tiers: ['Wood', 'Stone', 'Reinforced'], hp: [120, 320, 700], up: [{ stone: 6, wood: 2 }, { stone: 10, wood: 4, vine: 2 }] },
  floor:    { name: 'Floor',   tiers: ['Wood', 'Stone', 'Reinforced'], hp: [100, 260, 520], up: [{ stone: 5, wood: 2 }, { stone: 9, wood: 3, vine: 1 }] },
  shelter:  { name: 'Shelter', tiers: ['Thatch', 'Timber', 'Stone'],   hp: [220, 480, 950], up: [{ wood: 10, vine: 3, hide: 2 }, { stone: 16, wood: 8, vine: 4 }] },
  chest:    { name: 'Chest',   tiers: ['Wooden', 'Reinforced'],        hp: [150, 320], up: [{ wood: 6, stone: 3, hide: 2 }] },
  campfire: { name: 'Campfire', tiers: ['Stone ring'],                 hp: [80], up: [] },
};
const CHEST_SLOTS = [12, 20];

// Harvestable / interactive world objects. cd = regrow seconds, respawn = seconds until a removed object returns.
const RES_DEF = {
  palm:    { r: 0.55, hp: 7,  gather: { item: 'coconut', min: 1, max: 2, cd: 180, label: 'Pick Coconuts' }, chop: { wood: [3, 4], palm_leaf: [1, 2] }, respawn: 700 },
  jungle:  { r: 0.75, hp: 11, gather: { item: 'vine', min: 1, max: 2, cd: 70, label: 'Pull Vines' }, chop: { wood: [5, 7], vine: [1, 2] }, respawn: 900 },
  bush:    { r: 0.45, hp: 0,  gather: { item: 'berry', min: 2, max: 4, cd: 150, label: 'Pick Berries' } },
  banana:  { r: 0.3,  hp: 0,  gather: { item: 'banana', min: 1, max: 3, cd: 200, label: 'Pick Bananas' } },
  aloe:    { r: 0,    hp: 0,  gather: { item: 'aloe', min: 1, max: 1, cd: 260, label: 'Cut Aloe Vera' } },
  stick:   { r: 0,    pickup: { item: 'stick', min: 1, max: 2, label: 'Pick up Sticks' }, respawn: 480 },
  stone:   { r: 0,    pickup: { item: 'stone', min: 1, max: 2, label: 'Pick up Stones' }, respawn: 480 },
  frond:   { r: 0,    pickup: { item: 'palm_leaf', min: 1, max: 2, label: 'Pick up Palm Leaves' }, respawn: 480 },
  boulder: { r: 0.9,  hp: 0 },
};

const ANIMAL_DEFS = {
  deer:    { name: 'Deer',      hp: 32,  walk: 1.8, run: 8.5, kind: 'prey',     dmg: 0,  range: 0,   cd: 0,   meat: 3, hide: 1, count: 9,  size: 1.0 },
  boar:    { name: 'Wild Boar', hp: 50,  walk: 1.6, run: 6.8, kind: 'neutral',  dmg: 9,  range: 1.8, cd: 1.1, meat: 3, hide: 1, count: 6,  size: 0.95, sdmg: 6 },
  jaguar:  { name: 'Jaguar',    hp: 75,  walk: 2.2, run: 9.4, kind: 'predator', dmg: 14, range: 2.0, cd: 1.0, meat: 4, hide: 2, count: 4,  size: 1.0, aggro: 16, sdmg: 10 },
  croc:    { name: 'Crocodile', hp: 120, walk: 1.2, run: 6.6, kind: 'ambush',   dmg: 24, range: 2.5, cd: 1.7, meat: 5, hide: 3, count: 4,  size: 1.0, aggro: 10, sdmg: 8 },
  shark:   { name: 'Shark',     hp: 95,  walk: 3.0, run: 9.0, kind: 'aquatic',  dmg: 18, range: 2.6, cd: 1.5, meat: 4, hide: 0, count: 3,  size: 1.0, aggro: 32 },
};

const defaultSettings = { master: 0.8, ambient: 0.7, sfx: 0.8, sens: 1.0, fov: 70, quality: 'high', shadows: true, invert: false, fps: false, touch: 'auto' };
let settings = Object.assign({}, defaultSettings);
try { const s = JSON.parse(localStorage.getItem(SET_KEY) || 'null'); if (s) Object.assign(settings, s); } catch (e) { /* ignore */ }
function saveSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }

/* ===================================================================
   3. AUDIO  (all procedural — WebAudio)
   =================================================================== */
const Snd = (function () {
  let ctx = null, master, amb, sfx, white, brown, ocean, wind, rain, crick;
  let birdT = 2, crackT = 0.4;

  function mkBuffers() {
    const sr = ctx.sampleRate, len = sr * 3;
    white = ctx.createBuffer(1, len, sr); brown = ctx.createBuffer(1, len, sr);
    const a = white.getChannelData(0), b = brown.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; a[i] = w; last = (last + 0.02 * w) / 1.02; b[i] = last * 3.5; }
  }
  function loop(buf, type, f, q) {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q || 0.7;
    const g = ctx.createGain(); g.gain.value = 0;
    s.connect(fl); fl.connect(g); g.connect(amb); s.start();
    return { s, f: fl, g };
  }
  function setVol() {
    if (!ctx) return;
    master.gain.value = settings.master; amb.gain.value = settings.ambient; sfx.gain.value = settings.sfx;
  }
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    master = ctx.createGain(); master.connect(ctx.destination);
    amb = ctx.createGain(); amb.connect(master);
    sfx = ctx.createGain(); sfx.connect(master);
    mkBuffers();
    ocean = loop(brown, 'lowpass', 650, 0.5);
    wind = loop(brown, 'bandpass', 420, 0.7);
    rain = loop(white, 'highpass', 1800, 0.4);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.1;
    const lg = ctx.createGain(); lg.gain.value = 0.06; lfo.connect(lg); lg.connect(ocean.g.gain); lfo.start();
    // crickets: a high tone gated by a fast square LFO
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 4300;
    const gate = ctx.createGain(); gate.gain.value = 0.5;
    const l2 = ctx.createOscillator(); l2.type = 'square'; l2.frequency.value = 13;
    const l2g = ctx.createGain(); l2g.gain.value = 0.5; l2.connect(l2g); l2g.connect(gate.gain);
    crick = ctx.createGain(); crick.gain.value = 0;
    o.connect(gate); gate.connect(crick); crick.connect(amb); o.start(); l2.start();
    setVol();
  }

  function tone(f, d, type, vol, slide, delay) {
    if (!ctx) return;
    const t = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(sfx); o.start(t); o.stop(t + d + 0.03);
  }
  function noise(d, f, vol, type, delay, q) {
    if (!ctx) return;
    const t = ctx.currentTime + (delay || 0);
    const s = ctx.createBufferSource(); s.buffer = white;
    const fl = ctx.createBiquadFilter(); fl.type = type || 'bandpass'; fl.frequency.value = f; fl.Q.value = q || 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.02, d * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(fl); fl.connect(g); g.connect(sfx);
    s.start(t, Math.random() * 2, d + 0.05);
  }
  function chirp(v) {
    const n = randi(2, 4), f0 = rand(1700, 3400);
    for (let i = 0; i < n; i++) {
      const t = ctx.currentTime + i * 0.12;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; const f = f0 * (1 + i * 0.08 * rand(-1, 1));
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * rand(0.7, 1.5), t + 0.09);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g); g.connect(amb); o.start(t); o.stop(t + 0.13);
    }
  }
  function update(dt, e) {
    if (!ctx) return;
    const t = ctx.currentTime;
    ocean.g.gain.setTargetAtTime(0.2 * e.ocean * (e.under ? 0.5 : 1) + 0.0001, t, 0.4);
    wind.g.gain.setTargetAtTime(0.04 + 0.22 * e.wind, t, 0.5);
    wind.f.frequency.setTargetAtTime(350 + e.wind * 500, t, 0.5);
    rain.g.gain.setTargetAtTime(0.16 * e.rain * (e.under ? 0.3 : 1), t, 0.4);
    crick.gain.setTargetAtTime(0.028 * e.night * e.inland * (1 - e.rain), t, 0.6);
    birdT -= dt;
    if (birdT <= 0) { birdT = rand(1.2, 4.5); if (e.day * e.inland * (1 - e.rain) > 0.25) chirp(0.035 * e.inland); }
    if (e.fire > 0) { crackT -= dt; if (crackT <= 0) { crackT = rand(0.08, 0.5); noise(0.05, rand(1800, 4500), 0.12 * e.fire, 'bandpass'); } }
  }

  return {
    init, setVol, update,
    resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); },
    step(kind) { noise(0.07, kind === 'sand' ? 900 : kind === 'wood' ? 600 : 1500, 0.1, 'bandpass'); },
    splash() { noise(0.35, 1400, 0.28, 'bandpass'); noise(0.5, 500, 0.2, 'lowpass', 0.05); },
    pickup() { tone(660, 0.08, 'sine', 0.16); tone(990, 0.1, 'sine', 0.14, 0, 0.07); },
    craft() { [440, 554, 659, 880].forEach((f, i) => tone(f, 0.12, 'square', 0.07, 0, i * 0.07)); },
    click() { tone(520, 0.05, 'triangle', 0.1); },
    swing() { noise(0.16, 900, 0.1, 'bandpass'); },
    hit() { noise(0.12, 300, 0.3, 'lowpass'); tone(110, 0.12, 'square', 0.12, 60); },
    chop() { noise(0.1, 700, 0.32, 'bandpass'); tone(150, 0.09, 'square', 0.14, 70); },
    crack() { noise(0.5, 400, 0.4, 'lowpass'); tone(90, 0.4, 'sawtooth', 0.12, 40); },
    hurt() { tone(180, 0.25, 'sawtooth', 0.22, 70); noise(0.15, 500, 0.2, 'lowpass'); },
    eat() { for (let i = 0; i < 3; i++) noise(0.06, 1800, 0.14, 'bandpass', i * 0.11); },
    drink() { for (let i = 0; i < 3; i++) tone(300 + i * 60, 0.09, 'sine', 0.12, 220, i * 0.12); },
    place() { noise(0.14, 350, 0.3, 'lowpass'); tone(130, 0.12, 'square', 0.12, 80); },
    bite() { tone(880, 0.1, 'sine', 0.2); tone(1180, 0.14, 'sine', 0.18, 0, 0.1); },
    growl(big) { tone(big ? 70 : 100, 0.7, 'sawtooth', 0.2, big ? 45 : 70); noise(0.6, 300, 0.12, 'lowpass'); },
    sizzle() { noise(0.5, 5200, 0.1, 'highpass'); },
    warn() { tone(330, 0.15, 'square', 0.08); tone(247, 0.2, 'square', 0.08, 0, 0.15); },
    thunder() { noise(2.6, 160, 0.9, 'lowpass', 0, 0.4); noise(1.4, 90, 0.8, 'lowpass', 0.3, 0.4); },
    upgrade() { [330, 440, 523, 659].forEach((f, i) => tone(f, 0.14, 'triangle', 0.12, 0, i * 0.08)); },
    break() { noise(0.3, 600, 0.3, 'bandpass'); tone(200, 0.25, 'square', 0.1, 50); },
  };
})();

/* ===================================================================
   4. GAME STATE
   =================================================================== */
const G = {
  mode: 'loading',          // loading | menu | playing | paused | dead
  time: 7.2,                // hour of day 0..24
  day: 1,
  t: 0,                     // seconds of play (monotonic, for cooldowns)
  frame: 0, fps: 60,
  ui: null,                 // open panel: inv | craft | chest | null
  saveT: 0, kills: 0,
  lightning: 0, thunderIn: -1,
  weather: { type: 'clear', next: 90, rain: 0, cloud: 0.12, wind: 0.3, storm: 0, tRain: 0, tCloud: 0.12, tWind: 0.3, tStorm: 0 },
  spawn: { x: 0, z: 150 },
  build: { rot: 0, ok: false, x: 0, z: 0, type: null },
  fish: { state: 'idle', t: 0, bx: 0, bz: 0 },
  openChest: null,
  menuOrbit: 0,
  hasSave: false,
};

const P = {
  x: 0, y: 0, z: 0, vy: 0, yaw: 0, pitch: -0.28, face: 0, speed: 0,
  grounded: true, swimming: false, wasSwimming: false, wading: false,
  health: 100, hunger: 90, thirst: 90, stamina: 100, exhausted: false,
  attackT: -1, attackCd: 0, hitDone: true, hurtT: 0, stepT: 0, walkPhase: 0,
  sel: 0, third: true, dead: false, cause: '', camDist: 5.2, shake: 0,
  sleeping: false, lastMsg: 0,
};

let inv = new Array(INV_SIZE).fill(null);
let invDirty = true;
const structs = [];
const animals = [];
const carcasses = [];

/* ===================================================================
   5. RENDERER, LIGHTS, SKY, WEATHER VISUALS
   =================================================================== */
const canvas = $('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.FogExp2(0x87ceeb, 0.004);
const camera = new THREE.PerspectiveCamera(70, 1, 0.12, 1100);
camera.rotation.order = 'YXZ';
scene.add(camera);

const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x4a5a30, 0.7); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d0, 1.1);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
{ const c = sun.shadow.camera; c.left = -50; c.right = 50; c.top = 50; c.bottom = -50; c.near = 1; c.far = 280; }
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.35;
scene.add(sun); scene.add(sun.target);
const fireLight = new THREE.PointLight(0xff9a3c, 0, 20, 2); scene.add(fireLight);
const focus = new THREE.Vector3();

function radialTex(inner, outer, size) {
  size = size || 128;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

// --- sun / moon / stars / clouds
const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(13, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff4c8, fog: false }));
const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex('rgba(255,235,180,0.95)', 'rgba(255,190,110,0)'), transparent: true, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
sunGlow.scale.set(170, 170, 1);
const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(8, 16, 12), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false }));
const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex('rgba(170,190,255,0.5)', 'rgba(120,150,255,0)'), transparent: true, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
moonGlow.scale.set(80, 80, 1);
scene.add(sunMesh, sunGlow, moonMesh, moonGlow);

const stars = (function () {
  const n = 1400, a = new Float32Array(n * 3), r = mulberry32(77);
  for (let i = 0; i < n; i++) {
    const th = r() * Math.PI * 2, ph = Math.acos(r() * 0.98), rad = 700;
    a[i * 3] = Math.sin(ph) * Math.cos(th) * rad; a[i * 3 + 1] = Math.cos(ph) * rad; a[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * rad;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  p.frustumCulled = false; scene.add(p); return p;
})();

const cloudMat = new THREE.SpriteMaterial({ map: radialTex('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)', 128), transparent: true, opacity: 0.4, depthWrite: false, fog: false });
const clouds = [];
for (let i = 0; i < 30; i++) {
  const grp = new THREE.Group(), n = randi(5, 9);
  for (let j = 0; j < n; j++) {
    const s = new THREE.Sprite(cloudMat); const sz = rand(50, 100);
    s.position.set(rand(-40, 40), rand(-4, 4), rand(-22, 22)); s.scale.set(sz, sz * 0.5, 1); grp.add(s);
  }
  grp.position.set(rand(-600, 600), rand(140, 200), rand(-600, 600));
  scene.add(grp); clouds.push(grp);
}

// --- rain
const RAIN_N = 2400;
const rainArr = new Float32Array(RAIN_N * 6);
const rdx = new Float32Array(RAIN_N), rdy = new Float32Array(RAIN_N), rdz = new Float32Array(RAIN_N);
for (let i = 0; i < RAIN_N; i++) { rdx[i] = rand(-24, 24); rdy[i] = rand(0, 26); rdz[i] = rand(-24, 24); }
const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainArr, 3));
const rainLines = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xb8d0e8, transparent: true, opacity: 0.5, depthWrite: false }));
rainLines.frustumCulled = false; rainLines.visible = false; scene.add(rainLines);

function updateRain(dt) {
  const W = G.weather;
  if (W.rain < 0.03) { rainLines.visible = false; return; }
  rainLines.visible = true;
  const n = Math.floor(RAIN_N * clamp(W.rain, 0, 1));
  rainGeo.setDrawRange(0, n * 2);
  const bx = camera.position.x, by = camera.position.y - 9, bz = camera.position.z, sl = 0.5 + W.wind * 1.4;
  for (let i = 0; i < n; i++) {
    rdy[i] -= (26 + (i % 7)) * dt; rdx[i] += sl * dt * 3;
    if (rdy[i] < 0) { rdy[i] = 26 + Math.random() * 4; rdx[i] = rand(-24, 24); rdz[i] = rand(-24, 24); }
    const x = bx + rdx[i], y = by + rdy[i], z = bz + rdz[i], k = i * 6;
    rainArr[k] = x; rainArr[k + 1] = y; rainArr[k + 2] = z;
    rainArr[k + 3] = x - sl * 0.12; rainArr[k + 4] = y + 0.85; rainArr[k + 5] = z;
  }
  rainGeo.attributes.position.needsUpdate = true;
}

// --- sky / lighting / weather-driven colours
const SKYC = { day: new THREE.Color(0x7ec8f2), dusk: new THREE.Color(0xf29a5a), night: new THREE.Color(0x060a1c), gray: new THREE.Color(0x6a737c), white: new THREE.Color(0xffffff) };
const _sky = new THREE.Color(), _tmpc = new THREE.Color();
const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3(), lightDir = new THREE.Vector3();
let dayFactor = 1, nightFactor = 0, sunElev = 1;

function updateSky(dt) {
  const W = G.weather;
  const ang = (G.time / 24) * Math.PI * 2 - Math.PI / 2;
  sunDir.set(Math.cos(ang), Math.sin(ang), 0.32).normalize();
  moonDir.copy(sunDir).multiplyScalar(-1);
  sunElev = sunDir.y;
  dayFactor = smooth(-0.12, 0.28, sunElev);
  nightFactor = 1 - smooth(-0.25, 0.08, sunElev);
  const dusk = Math.exp(-Math.pow(sunElev / 0.2, 2));
  _sky.copy(SKYC.night).lerp(SKYC.day, dayFactor);
  _sky.lerp(SKYC.dusk, dusk * 0.65 * (1 - W.cloud * 0.5));
  _tmpc.copy(SKYC.gray).multiplyScalar(0.22 + 0.78 * dayFactor);
  _sky.lerp(_tmpc, clamp(W.cloud * 0.8 + W.storm * 0.12, 0, 0.92));
  if (G.lightning > 0) _sky.lerp(SKYC.white, G.lightning * 0.55);
  scene.background.copy(_sky); scene.fog.color.copy(_sky);
  scene.fog.density = 0.0042 + W.rain * 0.0032 + W.storm * 0.002 + nightFactor * 0.0006;

  const cloudDim = 1 - W.cloud * 0.55 - W.storm * 0.12;
  const useSun = sunElev > 0;
  lightDir.copy(useSun ? sunDir : moonDir);
  if (useSun) {
    sun.color.setHex(0xfff2d8).lerp(_tmpc.setHex(0xff9a50), clamp(dusk * 0.85, 0, 1));
    sun.intensity = 1.2 * smooth(0.0, 0.22, sunElev) * cloudDim;
  } else {
    sun.color.setHex(0x8096ff);
    sun.intensity = 0.3 * smooth(0.0, 0.2, -sunElev) * (1 - W.cloud * 0.5);
  }
  sun.position.copy(focus).addScaledVector(lightDir, 130);
  sun.target.position.copy(focus);

  hemi.color.copy(_sky).lerp(SKYC.white, 0.3);
  hemi.groundColor.setHex(0x3c4a28).multiplyScalar(0.3 + 0.7 * dayFactor);
  hemi.intensity = (0.22 + 0.55 * dayFactor) * (1 - W.cloud * 0.2) + G.lightning * 1.8;

  const cp = camera.position;
  sunMesh.position.copy(cp).addScaledVector(sunDir, 520); sunGlow.position.copy(sunMesh.position);
  moonMesh.position.copy(cp).addScaledVector(moonDir, 520); moonGlow.position.copy(moonMesh.position);
  const sv = sunElev > -0.1, mv = sunElev < 0.1;
  sunMesh.visible = sv; sunGlow.visible = sv; moonMesh.visible = mv; moonGlow.visible = mv;
  sunGlow.material.opacity = (1 - W.cloud * 0.75); moonGlow.material.opacity = 1 - W.cloud * 0.8;
  sunMesh.material.color.setHex(0xfff4c8).lerp(_tmpc.setHex(0xff8a40), dusk * 0.7);
  stars.position.copy(cp); stars.material.opacity = clamp(nightFactor * (1 - W.cloud * 0.9), 0, 1); stars.visible = stars.material.opacity > 0.02;

  // clouds
  const lit = (0.16 + 0.84 * dayFactor) * (1 - W.storm * 0.55);
  cloudMat.color.setRGB(lit, lit * 0.99, lit * 1.02).lerp(_tmpc.setHex(0xff9060), dusk * 0.25 * (1 - W.cloud));
  cloudMat.opacity = clamp(0.1 + W.cloud * 0.8, 0, 0.92);
  const drift = (2 + W.wind * 7) * dt;
  for (const c of clouds) {
    c.position.x += drift;
    if (c.position.x - cp.x > 650) c.position.x -= 1300; else if (c.position.x - cp.x < -650) c.position.x += 1300;
    if (c.position.z - cp.z > 650) c.position.z -= 1300; else if (c.position.z - cp.z < -650) c.position.z += 1300;
  }
  // lightning flash decay
  if (G.lightning > 0) { G.lightning = Math.max(0, G.lightning - dt * 3.2); const f = $('fx-flash'); if (f) f.style.opacity = (G.lightning * 0.5).toFixed(2); }
}

// --- ocean
const WSEG = 96, WSIZE = 960, WCELL = WSIZE / WSEG;
const waterGeo = new THREE.PlaneGeometry(WSIZE, WSIZE, WSEG, WSEG); waterGeo.rotateX(-Math.PI / 2);
const waterMat = new THREE.MeshPhongMaterial({ color: 0x2a9ec4, transparent: true, opacity: 0.8, shininess: 110, specular: 0xaaccdd });
const water = new THREE.Mesh(waterGeo, waterMat); water.frustumCulled = false; scene.add(water);
let waveT = 0;
const waveAmp = () => 0.15 + G.weather.storm * 0.38 + G.weather.wind * 0.05;
function waveY(x, z) {
  const a = waveAmp();
  return Math.sin(x * 0.09 + waveT * 0.9) * a + Math.cos(z * 0.11 + waveT * 0.75) * a * 0.8 + Math.sin((x + z) * 0.21 + waveT * 1.7) * a * 0.35;
}
function updateWater(dt) {
  waveT += dt;
  water.position.x = Math.round(focus.x / WCELL) * WCELL; water.position.z = Math.round(focus.z / WCELL) * WCELL;
  const pa = waterGeo.attributes.position, n = pa.count, ox = water.position.x, oz = water.position.z, a = waveAmp();
  for (let i = 0; i < n; i++) {
    const x = pa.getX(i) + ox, z = pa.getZ(i) + oz;
    pa.setY(i, Math.sin(x * 0.09 + waveT * 0.9) * a + Math.cos(z * 0.11 + waveT * 0.75) * a * 0.8 + Math.sin((x + z) * 0.21 + waveT * 1.7) * a * 0.35);
  }
  pa.needsUpdate = true;
  if (G.frame % 2 === 0) waterGeo.computeVertexNormals();
  waterMat.color.setRGB(0.16, 0.62, 0.77).multiplyScalar(0.55 + 0.45 * dayFactor);
}

function applyQuality() {
  const q = settings.quality, pr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(q === 'high' ? Math.min(pr, 2) : q === 'medium' ? Math.min(pr, 1.5) : 1);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  const sh = !!settings.shadows && q !== 'low';
  const changed = renderer.shadowMap.enabled !== sh;
  renderer.shadowMap.enabled = sh; sun.castShadow = sh;
  const ms = q === 'high' ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  if (changed) scene.traverse((o) => { if (o.material) { const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach((x) => { x.needsUpdate = true; }); } });
  camera.fov = settings.fov; camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  if (grassMesh) { grassMesh.visible = q !== 'low'; grassMesh.count = q === 'high' ? grassTotal : Math.floor(grassTotal * 0.5); }
  if (flowerMesh) flowerMesh.visible = q !== 'low';
}
window.addEventListener('resize', () => applyQuality());

/* ===================================================================
   6. GEOMETRY HELPERS
   =================================================================== */
const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _V = new THREE.Vector3(), _S = new THREE.Vector3();
const _E = new THREE.Euler(), _C = new THREE.Color(), _UP = new THREE.Vector3(0, 1, 0);

function T(x, y, z, rx, ry, rz, sx, sy, sz) {
  _E.set(rx || 0, ry || 0, rz || 0); _Q.setFromEuler(_E); _V.set(x || 0, y || 0, z || 0);
  _S.set(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
  return new THREE.Matrix4().compose(_V, _Q, _S);
}
function mergeGeos(list) {
  const prep = []; let total = 0;
  for (const it of list) {
    const g = it.geo.index ? it.geo.toNonIndexed() : it.geo.clone();
    if (it.m) g.applyMatrix4(it.m);
    prep.push({ g, c: new THREE.Color(it.color === undefined ? 0xffffff : it.color), grad: !!it.grad, jit: it.jit === undefined ? 0.06 : it.jit });
    total += g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const p of prep) {
    const g = p.g, n = g.attributes.position.count, pa = g.attributes.position.array;
    pos.set(pa, o * 3); nor.set(g.attributes.normal.array, o * 3);
    let y0 = 1e9, y1 = -1e9;
    if (p.grad) for (let i = 0; i < n; i++) { const y = pa[i * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    let f = 1;
    for (let i = 0; i < n; i++) {
      if (i % 3 === 0) f = 1 + (Math.random() - 0.5) * 2 * p.jit;
      let k = f; if (p.grad) k *= 0.5 + 0.5 * ((pa[i * 3 + 1] - y0) / Math.max(0.0001, y1 - y0));
      col[(o + i) * 3] = p.c.r * k; col[(o + i) * 3 + 1] = p.c.g * k; col[(o + i) * 3 + 2] = p.c.b * k;
    }
    o += n; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
function cylItem(a, b, r0, r1, color, seg, grad) {
  const dir = new THREE.Vector3().subVectors(b, a); const len = dir.length(); dir.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(_UP, dir);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  return { geo: new THREE.CylinderGeometry(r1, r0, len, seg || 6, 1, true), color, m, grad };
}
function leafItem(from, dir, len, w, color) {
  const d = dir.clone().normalize();
  const m = new THREE.Matrix4(); m.lookAt(d, new THREE.Vector3(), _UP);
  m.setPosition(from.clone().addScaledVector(d, len / 2));
  return { geo: new THREE.BoxGeometry(w, 0.05, len), color, m };
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

function palmGeo() {
  const L = [], segs = 7, H = 8.2, bend = 1.4;
  const pt = (t) => V3(bend * t * t, H * t, 0);
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs;
    L.push(cylItem(pt(t0), pt(t1), 0.36 - 0.16 * t0, 0.36 - 0.16 * t1, i % 2 ? 0x7a5a38 : 0x8d6c46, 6));
  }
  const top = pt(1), pitches = [0.5, -0.1, -0.8];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.3, hx = Math.cos(a), hz = Math.sin(a);
    let p = top.clone(); p.y -= 0.1;
    for (let s = 0; s < pitches.length; s++) {
      const pc = pitches[s], d = V3(hx * Math.cos(pc), Math.sin(pc), hz * Math.cos(pc)), len = 1.3, w = 0.66 - s * 0.12;
      L.push(leafItem(p, d, len, w, s % 2 ? 0x2f8a38 : 0x3d9c42));
      p = p.clone().addScaledVector(d, len);
    }
  }
  for (let k = 0; k < 3; k++) { const a = k * 2.1; L.push({ geo: new THREE.SphereGeometry(0.22, 5, 4), color: 0x5a3a1c, m: T(top.x + Math.cos(a) * 0.35, top.y - 0.35, Math.sin(a) * 0.35), jit: 0.02 }); }
  return mergeGeos(L);
}
function jungleGeo() {
  const L = [];
  L.push(cylItem(V3(0, -0.3, 0), V3(0, 6.2, 0), 0.62, 0.38, 0x6b4e32, 7));
  const blobs = [[0, 7.4, 0, 2.8], [1.8, 6.6, 0.6, 2.1], [-1.7, 6.8, -0.5, 2.2], [0.5, 8.6, 1.2, 2.0], [-0.6, 8.4, -1.4, 2.1], [0.9, 6.4, -1.6, 1.8]];
  blobs.forEach((b, i) => L.push({ geo: new THREE.IcosahedronGeometry(b[3], 0), color: [0x2c7a2f, 0x3a8c34, 0x246a2a][i % 3], m: T(b[0], b[1], b[2], 0, i, 0, 1, 0.8, 1), jit: 0.1 }));
  for (let k = 0; k < 6; k++) { const a = k * 1.05, x = Math.cos(a) * 1.9, z = Math.sin(a) * 1.9; L.push(cylItem(V3(x, 6.6, z), V3(x * 1.05, 3.0 + (k % 3), z * 1.05), 0.05, 0.03, 0x4a7a2a, 3)); }
  return mergeGeos(L);
}
function bushGeo() {
  const L = [];
  [[0, 0.45, 0, 0.7], [0.5, 0.38, 0.3, 0.5], [-0.45, 0.36, -0.25, 0.52]].forEach((b, i) => L.push({ geo: new THREE.IcosahedronGeometry(b[3], 0), color: [0x3d8b3a, 0x2f7a33, 0x4a9a40][i], m: T(b[0], b[1], b[2], 0, i * 1.3, 0, 1, 0.8, 1) }));
  for (let k = 0; k < 10; k++) { const a = k * 2.4, h = 0.3 + ((k * 37) % 5) * 0.12; L.push({ geo: new THREE.SphereGeometry(0.075, 4, 3), color: 0xc01e3c, m: T(Math.cos(a) * 0.62 * (0.8 + 0.2 * Math.sin(k)), h, Math.sin(a) * 0.56), jit: 0 }); }
  return mergeGeos(L);
}
function bananaGeo() {
  const L = [];
  L.push(cylItem(V3(0, -0.1, 0), V3(0, 1.9, 0), 0.2, 0.14, 0x8cb04a, 6));
  for (let k = 0; k < 7; k++) {
    const a = k * 0.9, hx = Math.cos(a), hz = Math.sin(a); let p = V3(0, 1.85, 0);
    [0.75, -0.25].forEach((pc, s) => { const d = V3(hx * Math.cos(pc), Math.sin(pc), hz * Math.cos(pc)); L.push(leafItem(p, d, 1.2, 0.8 - s * 0.2, s ? 0x3f9a34 : 0x4aa83a)); p = p.clone().addScaledVector(d, 1.2); });
  }
  for (let k = 0; k < 5; k++) { const a = k * 1.25; L.push(cylItem(V3(Math.cos(a) * 0.18, 1.7, Math.sin(a) * 0.18), V3(Math.cos(a) * 0.24, 1.35, Math.sin(a) * 0.24), 0.05, 0.04, 0xe6d247, 4)); }
  return mergeGeos(L);
}
function aloeGeo() {
  const L = [];
  for (let k = 0; k < 7; k++) { const a = k * 0.9; L.push(cylItem(V3(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), V3(Math.cos(a) * 0.42, 0.62, Math.sin(a) * 0.42), 0.1, 0.01, 0x6aae6a, 4)); }
  return mergeGeos(L);
}
function stoneGeo() {
  return mergeGeos([{ geo: new THREE.IcosahedronGeometry(0.2, 0), color: 0x8d8d90, m: T(0, 0.1, 0, 0, 0.4, 0, 1, 0.65, 0.9), jit: 0.12 }, { geo: new THREE.IcosahedronGeometry(0.12, 0), color: 0x77777a, m: T(0.28, 0.06, 0.12, 0, 1, 0, 1, 0.7, 1), jit: 0.12 }]);
}
function stickGeo() {
  return mergeGeos([cylItem(V3(-0.45, 0.04, 0), V3(0.45, 0.05, 0.1), 0.03, 0.025, 0x6b4a2a, 4), cylItem(V3(-0.3, 0.08, -0.2), V3(0.35, 0.06, 0.25), 0.028, 0.02, 0x7a5632, 4)]);
}
function frondGeo() {
  return mergeGeos([leafItem(V3(-0.8, 0.05, 0), V3(1, 0.02, 0), 1.6, 0.55, 0x3f9a3f), leafItem(V3(-0.5, 0.08, -0.5), V3(0.6, 0.03, 0.8), 1.3, 0.45, 0x4aa83a)]);
}
function boulderGeo() {
  return mergeGeos([{ geo: new THREE.DodecahedronGeometry(1, 0), color: 0x77746e, m: T(0, 0.3, 0, 0, 0.3, 0, 1, 0.75, 1), jit: 0.1 }, { geo: new THREE.IcosahedronGeometry(0.6, 0), color: 0x4f6b3a, m: T(0.1, 0.78, 0, 0, 0.5, 0, 1.1, 0.4, 1), jit: 0.1 }, { geo: new THREE.DodecahedronGeometry(0.5, 0), color: 0x6c6a64, m: T(0.9, 0.1, 0.4, 0, 1, 0, 1, 0.8, 1), jit: 0.1 }]);
}
function grassGeo() {
  return mergeGeos([cylItem(V3(0, 0, 0), V3(0.15, 0.75, 0.05), 0.07, 0, 0x4a9a3a, 3, true), cylItem(V3(0, 0, 0), V3(-0.12, 0.92, -0.1), 0.07, 0, 0x5aa83f, 3, true), cylItem(V3(0, 0, 0), V3(0, 0.6, 0.18), 0.06, 0, 0x3f8a35, 3, true)]);
}
function flowerGeo() {
  return mergeGeos([cylItem(V3(0, 0, 0), V3(0, 0.5, 0), 0.015, 0.015, 0xffffff, 3), { geo: new THREE.SphereGeometry(0.09, 5, 4), color: 0xffffff, m: T(0, 0.52, 0), jit: 0 }]);
}

/* ---- materials (trees sway in the wind via a patched vertex shader) ---- */
const swayU = { time: { value: 0 }, wind: { value: 0.4 } };
function swayMat(amount) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = swayU.time; sh.uniforms.uWind = swayU.wind; sh.uniforms.uSway = { value: amount };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nuniform float uSway;')
      .replace('#include <begin_vertex>', `vec3 transformed = vec3( position );
#ifdef USE_INSTANCING
  float swPh = instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.13;
#else
  float swPh = 0.0;
#endif
float swH = max( position.y, 0.0 );
float swA = swH * swH * uSway;
transformed.x += sin( uTime * 1.7 + swPh ) * swA * uWind;
transformed.z += cos( uTime * 1.3 + swPh * 1.4 ) * swA * uWind * 0.8;`);
  };
  return m;
}

/* ===================================================================
   7. WORLD: TERRAIN, RIVERS, VEGETATION, RESOURCES
   =================================================================== */
const noiseA = makeNoise(WORLD_SEED), noiseB = makeNoise(WORLD_SEED + 77), noiseC = makeNoise(WORLD_SEED + 191);
const rivers = [];
[0.75, 2.6, 4.35].forEach((a0, ri) => {
  const pts = [];
  for (let k = 0; k <= 14; k++) { const r = 62 + k * 8, a = a0 + Math.sin(k * 0.55 + ri * 2) * 0.16; pts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r }); }
  rivers.push(pts);
});
function riverDist(x, z) {
  let best = 1e9;
  for (const pts of rivers) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], abx = b.x - a.x, abz = b.z - a.z;
      let t = ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz); t = clamp(t, 0, 1);
      const dx = x - (a.x + abx * t), dz = z - (a.z + abz * t), d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}
function rawHeight(x, z) {
  const d = Math.hypot(x, z);
  const warp = (fbm(noiseA, x * 0.011 + 3.1, z * 0.011 - 1.7, 4) - 0.5) * 80;
  const t = (142 - (d + warp)) / 142;
  let h;
  if (t < 0) h = t * 28;
  else h = Math.pow(t, 0.9) * 8 + Math.pow(t, 3) * 30 + (fbm(noiseB, x * 0.03, z * 0.03, 3) - 0.5) * 5 * t + (fbm(noiseC, x * 0.06, z * 0.06, 2) - 0.5) * 1.2 * Math.min(1, t * 6);
  return Math.max(h, -14);
}
function carve(x, z, h) {
  const rd = riverDist(x, z);
  if (rd >= 11) return h;
  const m = 1 - smooth(5, 9.5, h), f = 1 - smooth(2.2, 10, rd), k = f * m;
  return h * (1 - k) + (-1.1) * k;
}

let H = null, RAW = null, terrainMesh = null, grassMesh = null, flowerMesh = null, grassTotal = 0;
function sampleGrid(arr, x, z) {
  const u = (x + HALF) / CELL, v = (z + HALF) / CELL;
  if (u < 0 || v < 0 || u >= RES || v >= RES) return -14;
  const i = Math.floor(v), j = Math.floor(u), fu = u - j, fv = v - i, W1 = RES + 1;
  const a = arr[i * W1 + j], b = arr[i * W1 + j + 1], c = arr[(i + 1) * W1 + j], d = arr[(i + 1) * W1 + j + 1];
  return a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
}
const getH = (x, z) => sampleGrid(H, x, z);
const isFresh = (x, z) => sampleGrid(RAW, x, z) > 0.03;
const slopeAt = (x, z) => Math.max(Math.abs(getH(x + 1.5, z) - getH(x - 1.5, z)), Math.abs(getH(x, z + 1.5) - getH(x, z - 1.5))) / 3;

// resource registry + spatial hash
const resources = [];
const RH = new Map(), RCELL = 8;
const rkey = (cx, cz) => cx * 4096 + cz;
function hashAdd(r) {
  const k = rkey(Math.floor(r.x / RCELL), Math.floor(r.z / RCELL));
  let a = RH.get(k); if (!a) { a = []; RH.set(k, a); } a.push(r);
}
function queryRes(x, z, rad, fn) {
  const x0 = Math.floor((x - rad) / RCELL), x1 = Math.floor((x + rad) / RCELL), z0 = Math.floor((z - rad) / RCELL), z1 = Math.floor((z + rad) / RCELL);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const a = RH.get(rkey(cx, cz)); if (a) for (let i = 0; i < a.length; i++) fn(a[i]); }
}
function makeInst(geo, mat, cap, cast) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.count = 0; m.frustumCulled = false; m.castShadow = !!cast; m.receiveShadow = false; scene.add(m); return m;
}
function setInst(mesh, i, x, y, z, sx, sy, ry) {
  _E.set(0, ry || 0, 0); _Q.setFromEuler(_E); _V.set(x, y, z); _S.set(sx, sy, sx); _M.compose(_V, _Q, _S);
  mesh.setMatrixAt(i, _M); mesh.instanceMatrix.needsUpdate = true;
}
function addRes(kind, mesh, x, y, z, sx, sy, ry, col) {
  const idx = mesh.count; mesh.count++;
  setInst(mesh, idx, x, y, z, sx, sy, ry);
  if (col) mesh.setColorAt(idx, col);
  const def = RES_DEF[kind] || {};
  const r = { id: resources.length, kind, mesh, idx, x, y, z, sx, sy, ry, r: (def.r || 0) * sx, hp: def.hp || 0, ready: 0, removed: false, respawnAt: 0 };
  resources.push(r); hashAdd(r); return r;
}
function hideRes(r) { r.removed = true; setInst(r.mesh, r.idx, r.x, r.y, r.z, 0, 0, r.ry); }
function showRes(r) { r.removed = false; r.hp = (RES_DEF[r.kind] || {}).hp || 0; setInst(r.mesh, r.idx, r.x, r.y, r.z, r.sx, r.sy, r.ry); }

const meshes = {};
function setProg(p, txt) {
  const b = $('loading-bar'); if (b) b.style.width = Math.round(p * 100) + '%';
  if (txt) { const t = $('loading-text'); if (t) t.textContent = txt; }
}
const tick = () => new Promise((r) => setTimeout(r, 0));

async function genWorld() {
  const W1 = RES + 1;
  H = new Float32Array(W1 * W1); RAW = new Float32Array(W1 * W1);
  for (let i = 0; i < W1; i++) {
    const z = -HALF + i * CELL;
    for (let j = 0; j < W1; j++) {
      const x = -HALF + j * CELL, raw = rawHeight(x, z);
      RAW[i * W1 + j] = raw; H[i * W1 + j] = carve(x, z, raw);
    }
    if (i % 10 === 0) { setProg(0.02 + 0.28 * (i / W1), 'Shaping the island…'); await tick(); }
  }

  // ---- terrain mesh
  setProg(0.32, 'Painting the terrain…'); await tick();
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, RES, RES); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, cnt = pos.count;
  for (let k = 0; k < cnt; k++) {
    const x = pos.getX(k), z = pos.getZ(k), i = Math.round((z + HALF) / CELL), j = Math.round((x + HALF) / CELL);
    pos.setY(k, H[i * W1 + j]);
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, colArr = new Float32Array(cnt * 3);
  const cSand = new THREE.Color(0xe6d6a2), cWet = new THREE.Color(0xb8a574), cGrass = new THREE.Color(0x5aa63f), cJungle = new THREE.Color(0x2f7d33);
  const cRock = new THREE.Color(0x7f786c), cDeep = new THREE.Color(0x24566a), cMud = new THREE.Color(0x7d6a48);
  for (let k = 0; k < cnt; k++) {
    const x = pos.getX(k), z = pos.getZ(k), h = pos.getY(k), ny = nrm.getY(k);
    const n1 = fbm(noiseC, x * 0.08, z * 0.08, 2), n2 = noiseA(x * 0.03 + 9, z * 0.03);
    const c = _C.copy(cGrass).lerp(cJungle, clamp(smooth(3, 11, h) * 0.75 + (n2 - 0.5) * 0.9, 0, 1));
    c.lerp(cSand, 1 - smooth(1.1, 2.7, h + (n1 - 0.5) * 1.4));
    if (h < 0.25) c.lerp(cWet, smooth(0.25, -0.35, h) * 0.85);
    if (h < -0.3) c.lerp(cDeep, clamp((-h - 0.3) / 6.5, 0, 0.9));
    c.lerp(cRock, Math.max(smooth(0.82, 0.62, ny), smooth(20, 30, h) * 0.7));
    const rd = riverDist(x, z); if (rd < 7 && h < 1.4 && h > -0.5) c.lerp(cMud, (1 - rd / 7) * 0.6);
    const v = 0.9 + n1 * 0.2;
    colArr[k * 3] = c.r * v; colArr[k * 3 + 1] = c.g * v; colArr[k * 3 + 2] = c.b * v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  terrainMesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrainMesh.receiveShadow = true; terrainMesh.castShadow = true; scene.add(terrainMesh);

  // ---- vegetation
  setProg(0.5, 'Growing the jungle…'); await tick();
  const swayTree = swayMat(0.0042), swayJungle = swayMat(0.003), swayBush = swayMat(0.12), swayBanana = swayMat(0.025), swayGrass = swayMat(0.22);
  const flat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const palmMesh = makeInst(palmGeo(), swayTree, 420, true);
  const jungleMesh = makeInst(jungleGeo(), swayJungle, 320, true);
  const bushMesh = makeInst(bushGeo(), swayBush, 140, false);
  const bananaMesh = makeInst(bananaGeo(), swayBanana, 80, false);
  const aloeMesh = makeInst(aloeGeo(), flat, 60, false);
  const boulderMesh = makeInst(boulderGeo(), flat, 80, true);
  const stickMesh = makeInst(stickGeo(), flat, 380, false);
  const stoneMesh = makeInst(stoneGeo(), flat, 320, false);
  const frondMesh = makeInst(frondGeo(), flat, 120, false);
  grassMesh = makeInst(grassGeo(), swayGrass, 6000, false);
  flowerMesh = makeInst(flowerGeo(), swayGrass, 600, false);
  Object.assign(meshes, { palmMesh, jungleMesh, bushMesh, bananaMesh, aloeMesh, boulderMesh, stickMesh, stoneMesh, frondMesh });

  const R = mulberry32(WORLD_SEED + 9), rr = (a, b) => a + R() * (b - a);
  const occ = new Set(), okey = (x, z) => Math.floor(x / 3) * 4096 + Math.floor(z / 3);
  const free = (x, z) => !occ.has(okey(x, z)), take = (x, z) => occ.add(okey(x, z));
  const tint = (lo, hi) => { const v = rr(lo, hi); return _C.setRGB(v, v * rr(0.96, 1.04), v * rr(0.9, 1)); };
  function scatter(count, tries, test, place) {
    let n = 0, t = 0;
    while (n < count && t < tries) {
      t++;
      const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 178, x = Math.cos(a) * r, z = Math.sin(a) * r, h = getH(x, z);
      if (test(x, z, h)) { place(x, z, h); n++; }
    }
    return n;
  }
  const palmRes = [];
  scatter(360, 12000, (x, z, h) => h > 0.9 && h < 5.2 && slopeAt(x, z) < 0.45 && free(x, z),
    (x, z, h) => { take(x, z); const s = rr(0.8, 1.3); palmRes.push(addRes('palm', palmMesh, x, h - 0.1, z, s, s * rr(0.9, 1.15), rr(0, 6.28), tint(0.85, 1.1))); });
  setProg(0.58, 'Growing the jungle…'); await tick();
  scatter(280, 14000, (x, z, h) => h > 3.5 && h < 18 && slopeAt(x, z) < 0.75 && fbm(noiseC, x * 0.02 + 5, z * 0.02, 2) > 0.47 && free(x, z),
    (x, z, h) => { take(x, z); const s = rr(0.85, 1.35); addRes('jungle', jungleMesh, x, h - 0.2, z, s, s * rr(0.9, 1.2), rr(0, 6.28), tint(0.8, 1.1)); });
  scatter(120, 6000, (x, z, h) => h > 1.8 && h < 10 && slopeAt(x, z) < 0.6 && free(x, z),
    (x, z, h) => { take(x, z); const s = rr(0.9, 1.3); addRes('bush', bushMesh, x, h - 0.05, z, s, s, rr(0, 6.28), tint(0.85, 1.1)); });
  scatter(64, 6000, (x, z, h) => h > 2 && h < 9 && slopeAt(x, z) < 0.5 && free(x, z),
    (x, z, h) => { take(x, z); const s = rr(0.9, 1.3); addRes('banana', bananaMesh, x, h - 0.05, z, s, s, rr(0, 6.28), tint(0.9, 1.1)); });
  scatter(46, 5000, (x, z, h) => h > 1.2 && h < 8 && slopeAt(x, z) < 0.6,
    (x, z, h) => { const s = rr(0.9, 1.4); addRes('aloe', aloeMesh, x, h - 0.02, z, s, s, rr(0, 6.28), tint(0.9, 1.1)); });
  scatter(60, 6000, (x, z, h) => h > 0.8 && h < 30 && slopeAt(x, z) < 1.3,
    (x, z, h) => { const s = rr(1.1, 3.0); addRes('boulder', boulderMesh, x, h - 0.15 * s, z, s, s * rr(0.8, 1.1), rr(0, 6.28), tint(0.85, 1.1)); });
  setProg(0.66, 'Scattering supplies…'); await tick();
  scatter(340, 9000, (x, z, h) => h > 1.0 && h < 18, (x, z, h) => addRes('stick', stickMesh, x, h + 0.02, z, rr(0.8, 1.3), 1, rr(0, 6.28), tint(0.85, 1.1)));
  scatter(280, 9000, (x, z, h) => h > 0.7 && h < 24, (x, z, h) => addRes('stone', stoneMesh, x, h, z, rr(0.9, 1.5), rr(0.9, 1.5), rr(0, 6.28), tint(0.85, 1.1)));
  for (let k = 0, placed = 0; k < 400 && placed < 100 && palmRes.length; k++) {
    const p = palmRes[Math.floor(R() * palmRes.length)], a = R() * 6.28, d = rr(1.6, 4), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, h = getH(x, z);
    if (h > 0.8) { addRes('frond', frondMesh, x, h + 0.02, z, rr(0.9, 1.3), 1, rr(0, 6.28), tint(0.85, 1.1)); placed++; }
  }
  setProg(0.78, 'Planting grass & flowers…'); await tick();
  const flowerCols = [0xff5a7a, 0xffd84a, 0xffffff, 0xb06aff, 0xff9a3a];
  grassTotal = scatter(6000, 24000, (x, z, h) => h > 1.0 && h < 20 && slopeAt(x, z) < 0.95, (x, z, h) => {
    const idx = grassMesh.count; grassMesh.count++; const s = rr(0.8, 1.7);
    setInst(grassMesh, idx, x, h - 0.03, z, s, s * rr(0.8, 1.4), rr(0, 6.28)); grassMesh.setColorAt(idx, _C.setRGB(rr(0.7, 1.1), rr(0.85, 1.2), rr(0.6, 1)));
  });
  scatter(520, 9000, (x, z, h) => h > 1.1 && h < 12 && slopeAt(x, z) < 0.7, (x, z, h) => {
    const idx = flowerMesh.count; flowerMesh.count++; const s = rr(0.8, 1.4);
    setInst(flowerMesh, idx, x, h - 0.02, z, s, s, rr(0, 6.28)); flowerMesh.setColorAt(idx, _C.setHex(pick(flowerCols)));
  });
  for (const m of [palmMesh, jungleMesh, bushMesh, bananaMesh, aloeMesh, boulderMesh, stickMesh, stoneMesh, frondMesh, grassMesh, flowerMesh]) {
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  // ---- spawn point: a beach on the southern coast
  G.spawn = findSpawn();
  setProg(0.92, 'Almost there…'); await tick();
  applyQuality();
}

function findSpawn() {
  for (const a of [1.57, 1.2, 1.9, 0.8, 2.3, 0.3, 2.8, 3.5, 4.0, 5.0]) {
    for (let r = 230; r > 40; r -= 1) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (getH(x, z) > 0.7 && riverDist(x, z) > 14) return { x: Math.cos(a) * (r - 3), z: Math.sin(a) * (r - 3) };
    }
  }
  return { x: 0, z: 0 };
}

/* ===================================================================
   8. PARTICLES
   =================================================================== */
const PN = 260;
const pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN), pGrav = new Float32Array(PN);
for (let i = 0; i < PN; i++) pPos[i * 3 + 1] = -999;
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const pPoints = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.2, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
pPoints.frustumCulled = false; scene.add(pPoints);
let pHead = 0;
function emit(x, y, z, vx, vy, vz, life, hex, grav) {
  const i = pHead; pHead = (pHead + 1) % PN; const k = i * 3;
  pPos[k] = x; pPos[k + 1] = y; pPos[k + 2] = z; pVel[k] = vx; pVel[k + 1] = vy; pVel[k + 2] = vz;
  pLife[i] = life; pGrav[i] = grav === undefined ? 9 : grav; _C.setHex(hex); pCol[k] = _C.r; pCol[k + 1] = _C.g; pCol[k + 2] = _C.b;
}
function burst(x, y, z, hex, n, spd) {
  for (let i = 0; i < n; i++) emit(x, y, z, rand(-1, 1) * spd, rand(0.3, 1) * spd, rand(-1, 1) * spd, rand(0.3, 0.7), hex);
}
function updateParticles(dt) {
  for (let i = 0; i < PN; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt; const k = i * 3;
    if (pLife[i] <= 0) { pPos[k + 1] = -999; continue; }
    pVel[k + 1] -= pGrav[i] * dt; pPos[k] += pVel[k] * dt; pPos[k + 1] += pVel[k + 1] * dt; pPos[k + 2] += pVel[k + 2] * dt;
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}

/* ===================================================================
   9. INVENTORY
   =================================================================== */
function invCount(id) { let n = 0; for (const s of inv) if (s && s.id === id) n += s.n; return n; }
function invFree(id) {
  const it = ITEMS[id]; let room = 0;
  for (const s of inv) { if (!s) room += it.stack; else if (s.id === id) room += it.stack - s.n; }
  return room;
}
function invAdd(id, n) {
  const it = ITEMS[id]; let left = n;
  if (it.stack > 1) for (const s of inv) { if (left <= 0) break; if (s && s.id === id && s.n < it.stack) { const a = Math.min(left, it.stack - s.n); s.n += a; left -= a; } }
  for (let i = 0; i < inv.length && left > 0; i++) {
    if (!inv[i]) { const a = Math.min(left, it.stack); inv[i] = { id, n: a }; if (it.dur) inv[i].d = it.dur; left -= a; }
  }
  invDirty = true; return left;
}
function invRemove(id, n) {
  let left = n;
  for (let i = inv.length - 1; i >= 0 && left > 0; i--) {
    const s = inv[i]; if (s && s.id === id) { const a = Math.min(left, s.n); s.n -= a; left -= a; if (s.n <= 0) inv[i] = null; }
  }
  invDirty = true; return left === 0;
}
const canAfford = (cost) => Object.keys(cost).every((k) => invCount(k) >= cost[k]);
const pay = (cost) => { Object.keys(cost).forEach((k) => invRemove(k, cost[k])); };
const costStr = (cost) => Object.keys(cost).map((k) => cost[k] + '× ' + ITEMS[k].name).join(', ');
function giveItem(id, n, quiet) {
  const left = invAdd(id, n), got = n - left;
  if (got > 0) { if (!quiet) { Snd.pickup(); notify('+' + got + ' ' + ITEMS[id].name, 'good'); } }
  if (left > 0) notify('Inventory full — ' + left + '× ' + ITEMS[id].name + ' left behind', 'warn');
  return left;
}
function toolWear(slot, amt) {
  const s = inv[slot]; if (!s || s.d === undefined) return;
  s.d -= amt; invDirty = true;
  if (s.d <= 0) { notify('Your ' + ITEMS[s.id].name + ' broke!', 'danger'); Snd.break(); inv[slot] = null; }
}
const equipped = () => inv[P.sel] || null;

/* ===================================================================
   10. PLAYER MODEL
   =================================================================== */
const playerGroup = new THREE.Group(); scene.add(playerGroup);
const PM = {};
let heldId = '__none__';
function buildPlayerModel() {
  const skin = new THREE.MeshLambertMaterial({ color: 0xd9a37a }), shirt = new THREE.MeshLambertMaterial({ color: 0xe6dfcc });
  const shorts = new THREE.MeshLambertMaterial({ color: 0x7a6a4a }), hair = new THREE.MeshLambertMaterial({ color: 0x2b1d14 }), dark = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; return m; };
  PM.torso = box(0.62, 0.74, 0.34, shirt, 0, 1.19, 0); playerGroup.add(PM.torso);
  PM.head = new THREE.Group(); PM.head.position.set(0, 1.78, 0);
  PM.head.add(box(0.36, 0.4, 0.36, skin, 0, 0, 0)); PM.head.add(box(0.4, 0.14, 0.4, hair, 0, 0.21, -0.02)); PM.head.add(box(0.4, 0.34, 0.08, hair, 0, 0.06, -0.17));
  PM.head.add(box(0.06, 0.06, 0.02, dark, -0.09, 0.03, 0.185)); PM.head.add(box(0.06, 0.06, 0.02, dark, 0.09, 0.03, 0.185));
  playerGroup.add(PM.head);
  const arm = (side) => {
    const piv = new THREE.Group(); piv.position.set(side * 0.4, 1.52, 0);
    piv.add(box(0.2, 0.3, 0.2, shirt, 0, -0.15, 0)); piv.add(box(0.18, 0.38, 0.18, skin, 0, -0.49, 0)); playerGroup.add(piv); return piv;
  };
  const leg = (side) => {
    const piv = new THREE.Group(); piv.position.set(side * 0.16, 0.84, 0);
    piv.add(box(0.25, 0.4, 0.26, shorts, 0, -0.2, 0)); piv.add(box(0.21, 0.44, 0.22, skin, 0, -0.62, 0)); playerGroup.add(piv); return piv;
  };
  PM.armL = arm(-1); PM.armR = arm(1); PM.legL = leg(-1); PM.legR = leg(1);
  PM.hand = new THREE.Group(); PM.hand.position.set(0, -0.68, 0.02); PM.armR.add(PM.hand);
  playerGroup.traverse((o) => { if (o.isMesh) o.castShadow = true; });
}
const HELD_COL = { coconut: 0x5a3a1c, banana: 0xe6d247, berry: 0x6a2a8a, aloe: 0x6aae6a, raw_meat: 0xb04040, cooked_meat: 0x8a4a22, raw_fish: 0x8aa0b0, cooked_fish: 0xc08a4a, flask_empty: 0xa8c8d8, flask_full: 0x4aa8e0 };
function buildHeld(id) {
  const g = new THREE.Group(), it = ITEMS[id]; if (!it) return g;
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
  const part = (geo, c, x, y, z, rx) => { const m = new THREE.Mesh(geo, mat(c)); m.position.set(x, y, z); if (rx) m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
  if (id === 'axe') { part(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 5), 0x7a5632, 0, -0.28, 0); part(new THREE.BoxGeometry(0.09, 0.22, 0.34), 0x8d8d90, 0, -0.62, 0.1); }
  else if (id === 'spear') { part(new THREE.CylinderGeometry(0.025, 0.025, 1.9, 5), 0x7a5632, 0, -0.55, 0); part(new THREE.ConeGeometry(0.06, 0.28, 5), 0x9a9aa0, 0, -1.63, 0, Math.PI); }
  else if (id === 'rod') {
    part(new THREE.CylinderGeometry(0.014, 0.028, 1.5, 5), 0x6b4a2a, 0, -0.55, 0);
    PM.rodTip = new THREE.Object3D(); PM.rodTip.position.set(0, -1.3, 0); g.add(PM.rodTip); g.rotation.x = -1.5;
  }
  else if (it.place) part(new THREE.BoxGeometry(0.22, 0.22, 0.22), id === 'campfire' ? 0x8a8a8a : 0x9c6a3a, 0, -0.08, 0.1);
  else if (it.food || id === 'flask_empty') {
    if (id.indexOf('flask') === 0) part(new THREE.CylinderGeometry(0.07, 0.08, 0.24, 7), HELD_COL[id], 0, -0.06, 0.08);
    else part(new THREE.SphereGeometry(0.1, 7, 6), HELD_COL[id] || 0xcccccc, 0, -0.06, 0.08);
  }
  return g;
}
function refreshHeld() {
  const s = equipped(), id = s ? s.id : null;
  if (id === heldId) return;
  heldId = id;
  while (PM.hand.children.length) PM.hand.remove(PM.hand.children[0]);
  PM.rodTip = null;
  if (id) PM.hand.add(buildHeld(id));
}

/* ===================================================================
   11. STRUCTURES  (building, upgrading, colliders)
   =================================================================== */
const structMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const ghostMat = new THREE.MeshBasicMaterial({ color: 0x44ff88, transparent: true, opacity: 0.45, depthWrite: false });
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
const TIERC = { wall: [0x9c6a3a, 0x8f8d86, 0x5a6068], floor: [0x8a5d33, 0x7f7d77, 0x50565e], swall: [0x8f7a45, 0x9c6a3a, 0x8f8d86], roof: [0x78993a, 0x8a5a2f, 0x62666d], chest: [0x8a5a2c, 0x5a5f66] };
const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
let structSeq = 0;

function structGeometry(type, tier, th) {
  const L = [];
  if (type === 'wall') {
    const c = TIERC.wall[tier];
    for (let k = 0; k < 5; k++) L.push({ geo: BOX(0.38, 3.6, 0.26), color: shade(c, 0.9 + ((k * 7) % 5) * 0.04), m: T(-0.8 + k * 0.4, 0.7, 0), jit: 0.03 });
    L.push({ geo: BOX(2.04, 0.14, 0.34), color: shade(c, 0.7), m: T(0, 0.45, 0) }); L.push({ geo: BOX(2.04, 0.14, 0.34), color: shade(c, 0.7), m: T(0, 1.85, 0) });
    if (tier >= 1) L.push({ geo: BOX(2.06, 0.16, 0.38), color: shade(c, 1.15), m: T(0, 2.5, 0) });
    if (tier >= 2) { L.push({ geo: BOX(0.14, 3.6, 0.4), color: 0x30343a, m: T(-0.95, 0.7, 0) }); L.push({ geo: BOX(0.14, 3.6, 0.4), color: 0x30343a, m: T(0.95, 0.7, 0) }); }
  } else if (type === 'floor') {
    const c = TIERC.floor[tier];
    for (let k = 0; k < 4; k++) L.push({ geo: BOX(0.48, th, 1.96), color: shade(c, 0.92 + (k % 2) * 0.1), m: T(-0.75 + k * 0.5, -th / 2, 0), jit: 0.03 });
  } else if (type === 'shelter') {
    const fc = TIERC.floor[Math.min(tier, 2)], wc = TIERC.swall[tier], rc = TIERC.roof[tier];
    for (let k = 0; k < 8; k++) L.push({ geo: BOX(0.49, th, 3.96), color: shade(fc, 0.92 + (k % 2) * 0.1), m: T(-1.75 + k * 0.5, -th / 2, 0), jit: 0.03 });
    for (let k = 0; k < 10; k++) {
      const o = -1.8 + k * 0.4, v = 0.9 + ((k * 5) % 4) * 0.05;
      L.push({ geo: BOX(0.38, 2.5, 0.2), color: shade(wc, v), m: T(o, 1.25, -1.9) });
      L.push({ geo: BOX(0.2, 2.5, 0.38), color: shade(wc, v), m: T(-1.9, 1.25, o) });
      L.push({ geo: BOX(0.2, 2.5, 0.38), color: shade(wc, v), m: T(1.9, 1.25, o) });
    }
    for (let k = 0; k < 3; k++) { L.push({ geo: BOX(0.38, 2.5, 0.2), color: shade(wc, 0.95), m: T(-1.8 + k * 0.4, 1.25, 1.9) }); L.push({ geo: BOX(0.38, 2.5, 0.2), color: shade(wc, 0.95), m: T(1.0 + k * 0.4, 1.25, 1.9) }); }
    L.push({ geo: BOX(1.9, 0.25, 0.26), color: 0x4a3220, m: T(0, 2.4, 1.9) });
    if (tier >= 1) [[-1.95, -1.95], [1.95, -1.95], [-1.95, 1.95], [1.95, 1.95]].forEach((p) => L.push({ geo: BOX(0.3, 2.7, 0.3), color: 0x4a3220, m: T(p[0], 1.35, p[1]) }));
    L.push({ geo: new THREE.ConeGeometry(3.3, 1.9, 4), color: rc, m: T(0, 3.45, 0, 0, Math.PI / 4, 0), jit: 0.08 });
    L.push({ geo: BOX(1.1, 0.22, 0.7), color: 0x4f8a3a, m: T(-1.1, 0.2, -1.4) }); L.push({ geo: BOX(0.35, 0.12, 0.5), color: 0xe8e0c8, m: T(-1.5, 0.4, -1.4) });
  } else if (type === 'chest') {
    const c = TIERC.chest[Math.min(tier, 1)], band = tier ? 0x9aa0a8 : 0x3a3a3a;
    L.push({ geo: BOX(0.9, 0.5, 0.6), color: c, m: T(0, 0.25, 0) }); L.push({ geo: BOX(0.94, 0.18, 0.64), color: shade(c, 1.12), m: T(0, 0.59, 0) });
    L.push({ geo: BOX(0.1, 0.52, 0.64), color: band, m: T(-0.3, 0.26, 0) }); L.push({ geo: BOX(0.1, 0.52, 0.64), color: band, m: T(0.3, 0.26, 0) });
    L.push({ geo: BOX(0.1, 0.14, 0.05), color: 0xd4a84a, m: T(0, 0.52, 0.32) });
  } else if (type === 'campfire') {
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; L.push({ geo: new THREE.IcosahedronGeometry(0.17, 0), color: shade(0x8a8a8a, 0.85 + (k % 3) * 0.1), m: T(Math.cos(a) * 0.58, 0.1, Math.sin(a) * 0.58), jit: 0.1 }); }
    for (let k = 0; k < 3; k++) { const a = k * 2.09; L.push(cylItem(V3(Math.cos(a) * 0.6, 0.12, Math.sin(a) * 0.6), V3(-Math.cos(a) * 0.1, 0.3, -Math.sin(a) * 0.1), 0.075, 0.065, 0x6b4a2a, 5)); }
    L.push({ geo: new THREE.CylinderGeometry(0.45, 0.45, 0.05, 8), color: 0x2a2622, m: T(0, 0.03, 0) });
  }
  return mergeGeos(L);
}
function makeFlames() {
  const g = new THREE.Group();
  const outer = new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const inner = new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.95, 6), outer); f1.position.y = 0.55;
  const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.7, 6), inner); f2.position.y = 0.42;
  const f3 = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.6, 5), outer); f3.position.set(0.18, 0.4, 0.1);
  g.add(f1, f2, f3); g.userData.parts = [f1, f2, f3]; return g;
}

const rotXZ = (x, z, k) => (k === 0 ? [x, z] : k === 1 ? [z, -x] : k === 2 ? [-x, -z] : [-z, x]);
function computeY(type, x, z, rot) {
  const pts = [];
  if (type === 'wall') { const dx = (rot & 1) ? 0 : 1, dz = (rot & 1) ? 1 : 0; pts.push([x - dx, z - dz], [x, z], [x + dx, z + dz]); }
  else if (type === 'floor') pts.push([x - 1, z - 1], [x + 1, z - 1], [x - 1, z + 1], [x + 1, z + 1], [x, z]);
  else if (type === 'shelter') { for (let i = -2; i <= 2; i += 2) for (let j = -2; j <= 2; j += 2) pts.push([x + i, z + j]); }
  else pts.push([x, z]);
  let mn = 1e9, mx = -1e9;
  for (const p of pts) { const h = getH(p[0], p[1]); if (h < mn) mn = h; if (h > mx) mx = h; }
  const o = { mn, mx, baseY: mx - 0.05, top: mx + 0.22, th: mx + 0.22 - mn + 0.8 };
  if (type === 'chest' || type === 'campfire') o.baseY = getH(x, z);
  return o;
}
function placeInfo(type, x, z, rot) {
  const y = computeY(type, x, z, rot); y.ok = true; y.why = '';
  if (y.mn < 0.15) { y.ok = false; y.why = 'Too close to the water'; }
  else if (type === 'wall' && y.mx - y.mn > 1.7) { y.ok = false; y.why = 'Ground is too uneven'; }
  else if (type === 'floor' && y.mx - y.mn > 1.5) { y.ok = false; y.why = 'Ground is too uneven'; }
  else if (type === 'shelter' && y.mx - y.mn > 2.2) { y.ok = false; y.why = 'Ground is too steep'; }
  if (y.ok) {
    for (const s of structs) {
      const dx = Math.abs(s.x - x), dz = Math.abs(s.z - z); if (dx > 5 || dz > 5) continue;
      if (type === 'wall' && s.type === 'wall' && dx < 0.5 && dz < 0.5 && (s.rot & 1) === (rot & 1)) { y.ok = false; y.why = 'A wall is already here'; break; }
      if (type === 'floor' && s.type === 'floor' && dx < 0.5 && dz < 0.5) { y.ok = false; y.why = 'A floor is already here'; break; }
      if (type === 'shelter' && dx < 3.6 && dz < 3.6 && (s.type === 'shelter' || s.type === 'floor')) { y.ok = false; y.why = 'Not enough space'; break; }
      if (s.type === 'shelter' && dx < 3.2 && dz < 3.2 && type !== 'wall') { y.ok = false; y.why = 'Not enough space'; break; }
      if ((type === 'chest' || type === 'campfire') && dx < 1.1 && dz < 1.1 && s.type !== 'floor') { y.ok = false; y.why = 'Something is in the way'; break; }
    }
  }
  return y;
}
function buildCols(s) {
  const cols = [], x = s.x, z = s.z;
  const add = (x0, x1, z0, z1, y0, y1) => cols.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), y0, y1 });
  if (s.type === 'wall') {
    if (s.rot & 1) add(x - 0.15, x + 0.15, z - 1, z + 1, s.baseY - 1.1, s.baseY + 2.5); else add(x - 1, x + 1, z - 0.15, z + 0.15, s.baseY - 1.1, s.baseY + 2.5);
  } else if (s.type === 'shelter') {
    const rects = [[-2, 2, -2, -1.8], [-2, -1.8, -2, 2], [1.8, 2, -2, 2], [-2, -0.75, 1.8, 2], [0.75, 2, 1.8, 2]];
    for (const r of rects) { const a = rotXZ(r[0], r[2], s.rot), b = rotXZ(r[1], r[3], s.rot); add(x + a[0], x + b[0], z + a[1], z + b[1], s.top, s.top + 2.5); }
  } else if (s.type === 'chest') {
    const a = rotXZ(-0.45, -0.3, s.rot), b = rotXZ(0.45, 0.3, s.rot); add(x + a[0], x + b[0], z + a[1], z + b[1], s.baseY, s.baseY + 0.65);
  }
  s.cols = cols;
}
function buildStructMesh(s) {
  if (s.mesh) { scene.remove(s.mesh); s.mesh.traverse((o) => { if (o.isMesh && o.geometry && !o.userData.shared) o.geometry.dispose(); }); }
  const grp = new THREE.Group();
  const geo = structGeometry(s.type, s.tier, s.th);
  const m = new THREE.Mesh(geo, structMat); m.castShadow = true; m.receiveShadow = true; grp.add(m);
  const yPos = (s.type === 'wall') ? s.baseY : (s.type === 'floor' || s.type === 'shelter') ? s.top : s.baseY;
  grp.position.set(s.x, yPos, s.z); grp.rotation.y = s.rot * Math.PI / 2;
  if (s.type === 'campfire') { s.flames = makeFlames(); s.flames.position.y = 0.1; s.flames.visible = s.fuel > 0; s.flames.traverse((o) => { if (o.isMesh) o.userData.shared = false; }); grp.add(s.flames); }
  s.mesh = grp; scene.add(grp);
}
function createStruct(type, x, z, rot, tier, extra) {
  const y = computeY(type, x, z, rot), def = STRUCTS[type];
  const s = { id: ++structSeq, type, x, z, rot, tier: tier || 0, baseY: y.baseY, top: y.top, th: y.th, mesh: null, cols: [], walk: false, hw: 0, hh: 0, br: 1.4, inv: null, fuel: 0, flames: null, hp: 0, maxhp: 0 };
  s.maxhp = def.hp[s.tier]; s.hp = s.maxhp;
  if (type === 'floor') { s.walk = true; s.hw = 1; s.hh = 1; s.br = 1.6; }
  if (type === 'shelter') { s.walk = true; s.hw = 2; s.hh = 2; s.br = 3.4; }
  if (type === 'chest') { s.inv = new Array(CHEST_SLOTS[Math.min(s.tier, 1)]).fill(null); s.br = 0.9; }
  if (type === 'campfire') s.br = 0.9;
  if (extra) {
    if (typeof extra.hp === 'number') s.hp = Math.min(s.maxhp, extra.hp);
    if (typeof extra.fuel === 'number') s.fuel = extra.fuel;
    if (extra.inv && s.inv) for (let i = 0; i < s.inv.length && i < extra.inv.length; i++) s.inv[i] = extra.inv[i] ? { id: extra.inv[i].id, n: extra.inv[i].n } : null;
  }
  buildCols(s); buildStructMesh(s); structs.push(s);
  return s;
}
function destroyStruct(s, announce) {
  const i = structs.indexOf(s); if (i < 0) return;
  structs.splice(i, 1);
  if (s.mesh) { scene.remove(s.mesh); s.mesh.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); }); }
  burst(s.x, s.baseY + 1, s.z, 0x9c6a3a, 14, 4);
  if (announce) { Snd.break(); notify('A ' + STRUCTS[s.type].name.toLowerCase() + ' was destroyed!', 'danger'); }
  if (G.openChest === s) closePanels();
}
function damageStruct(s, amt) {
  s.hp -= amt;
  if (s.hp <= 0) destroyStruct(s, true);
  else if (Math.random() < 0.08) burst(s.x, s.baseY + 1.2, s.z, 0x9c6a3a, 2, 2);
}
function upgradeStruct(s) {
  const def = STRUCTS[s.type];
  if (s.tier >= def.tiers.length - 1) { notify(def.name + ' is already at the highest level.'); return; }
  const cost = def.up[s.tier];
  if (!canAfford(cost)) { notify('Upgrade needs: ' + costStr(cost), 'warn'); Snd.warn(); return; }
  pay(cost); s.tier++; s.maxhp = def.hp[s.tier]; s.hp = s.maxhp;
  if (s.inv) while (s.inv.length < CHEST_SLOTS[Math.min(s.tier, 1)]) s.inv.push(null);
  buildStructMesh(s); Snd.upgrade(); burst(s.x, s.baseY + 1.2, s.z, 0xffe08a, 16, 4);
  notify(def.name + ' upgraded to ' + def.tiers[s.tier] + '!', 'good');
}
function dismantleStruct(s) {
  const def = STRUCTS[s.type];
  if (s.inv && s.inv.some((x) => x)) { notify('Empty the chest first.', 'warn'); return; }
  const item = s.type; if (!ITEMS[item]) return;
  if (invFree(item) < 1) { notify('Your inventory is full.', 'warn'); return; }
  invAdd(item, 1); destroyStruct(s, false); Snd.place(); notify(def.name + ' dismantled — blueprint returned.', 'info');
}
const litFireNear = (x, z, r) => { for (const s of structs) if (s.type === 'campfire' && s.fuel > 0 && Math.abs(s.x - x) < r && Math.abs(s.z - z) < r && Math.hypot(s.x - x, s.z - z) < r) return s; return null; };
function updateFires(dt) {
  const rain = G.weather.rain; let nearest = null, nd = 45;
  for (const s of structs) {
    if (s.type !== 'campfire') continue;
    if (s.fuel > 0) {
      const sheltered = structs.some((o) => o.type === 'shelter' && Math.abs(o.x - s.x) < 3 && Math.abs(o.z - s.z) < 3);
      s.fuel -= dt * (1 + (sheltered ? 0 : rain * 2.5));
      if (s.fuel <= 0) { s.fuel = 0; if (Math.hypot(s.x - P.x, s.z - P.z) < 30) notify('A campfire burned out.', 'warn'); }
    }
    const lit = s.fuel > 0;
    if (s.flames) {
      s.flames.visible = lit;
      if (lit) {
        const ps = s.flames.userData.parts, t = G.t * 12 + s.id;
        ps[0].scale.set(1 + Math.sin(t) * 0.1, 0.85 + Math.sin(t * 1.3) * 0.25, 1 + Math.cos(t * 0.9) * 0.1);
        ps[1].scale.set(1, 0.9 + Math.sin(t * 1.7 + 1) * 0.3, 1); ps[2].scale.set(1, 0.8 + Math.sin(t * 1.1 + 2) * 0.3, 1);
        if (Math.random() < dt * 5) emit(s.x + rand(-0.2, 0.2), s.baseY + 0.8, s.z + rand(-0.2, 0.2), rand(-0.3, 0.3), rand(1, 2), rand(-0.3, 0.3), rand(0.6, 1.2), 0xffa030, -0.5);
        const d = Math.hypot(s.x - camera.position.x, s.z - camera.position.z);
        if (d < nd) { nd = d; nearest = s; }
        if (G.mode === 'playing' && Math.hypot(s.x - P.x, s.z - P.z) < 0.75 && P.y < s.baseY + 0.6 && !P.swimming) hurtPlayer(5 * dt, 'burned in a campfire', true);
      }
    }
  }
  if (nearest) { fireLight.position.set(nearest.x, nearest.baseY + 1.2, nearest.z); fireLight.intensity = (1.7 + Math.sin(G.t * 17) * 0.25 + Math.random() * 0.2) * (0.5 + 0.5 * nightFactor); }
  else fireLight.intensity = 0;
  G.fireNear = nearest ? clamp(1 - nd / 25, 0, 1) : 0;
}

/* ---- build ghost (blueprint preview) ---- */
const ghosts = {};
let ghostCur = null;
function getGhost(type) {
  if (!ghosts[type]) {
    const grp = new THREE.Group(), m = new THREE.Mesh(structGeometry(type, 0, 1.0), ghostMat); m.renderOrder = 5; grp.add(m);
    grp.visible = false; scene.add(grp); ghosts[type] = grp;
  }
  return ghosts[type];
}
function updateBuildGhost() {
  const s = equipped(), it = s && ITEMS[s.id], type = it && it.place;
  if (ghostCur && (!type || ghosts[type] !== ghostCur)) { ghostCur.visible = false; ghostCur = null; }
  const hint = $('build-hint');
  if (!type || G.ui || G.mode !== 'playing') { G.build.type = null; if (hint) hint.style.display = 'none'; return; }
  const g = getGhost(type); ghostCur = g; g.visible = true; G.build.type = type;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), d = type === 'shelter' ? 5.4 : type === 'wall' ? 3.2 : 3.4;
  const tx = P.x + fx * d, tz = P.z + fz * d; let cx, cz, rot = G.build.rot;
  if (type === 'wall') { rot &= 1; if (rot === 0) { cx = Math.floor(tx / 2) * 2 + 1; cz = Math.round(tz / 2) * 2; } else { cx = Math.round(tx / 2) * 2; cz = Math.floor(tz / 2) * 2 + 1; } }
  else if (type === 'floor') { cx = Math.floor(tx / 2) * 2 + 1; cz = Math.floor(tz / 2) * 2 + 1; rot = 0; }
  else if (type === 'shelter') { cx = Math.round(tx / 2) * 2; cz = Math.round(tz / 2) * 2; }
  else { cx = Math.round(tx * 2) / 2; cz = Math.round(tz * 2) / 2; }
  const info = placeInfo(type, cx, cz, rot);
  if (Math.hypot(cx - P.x, cz - P.z) > 9) { info.ok = false; info.why = 'Too far away'; }
  G.build.ok = info.ok; G.build.why = info.why; G.build.x = cx; G.build.z = cz; G.build.finalRot = rot;
  g.position.set(cx, (type === 'wall') ? info.baseY : (type === 'floor' || type === 'shelter') ? info.top : info.baseY, cz);
  g.rotation.y = rot * Math.PI / 2;
  ghostMat.color.setHex(info.ok ? 0x44ff88 : 0xff4a4a);
  if (hint) { hint.style.display = 'block'; hint.innerHTML = info.ok ? '<kbd>LMB</kbd> place · <kbd>R</kbd> rotate' : '⚠ ' + info.why + ' · <kbd>R</kbd> rotate'; }
}
function tryPlace() {
  const s = equipped(); if (!s) return; const it = ITEMS[s.id]; if (!it.place || !G.build.type) return;
  if (!G.build.ok) { notify(G.build.why || 'Cannot build here', 'warn'); Snd.warn(); return; }
  const st = createStruct(it.place, G.build.x, G.build.z, G.build.finalRot || 0, 0);
  s.n--; if (s.n <= 0) inv[P.sel] = null; invDirty = true;
  Snd.place(); burst(st.x, st.baseY + 0.5, st.z, 0xd9b27a, 10, 3);
  if (it.place === 'shelter') notify('Shelter built! Sleep in it at night with E.', 'good');
}

/* ===================================================================
   12. COLLISION & TERRAIN QUERIES
   =================================================================== */
const COL = { x: 0, z: 0, hit: null };
function groundAt(x, z, py) {
  let g = getH(x, z);
  for (let i = 0; i < structs.length; i++) {
    const s = structs[i]; if (!s.walk) continue;
    if (Math.abs(x - s.x) <= s.hw && Math.abs(z - s.z) <= s.hh && s.top > g && s.top <= py + 0.95) g = s.top;
  }
  return g;
}
function collide(x, z, rad, y, withRes) {
  let hit = null;
  for (let si = 0; si < structs.length; si++) {
    const s = structs[si];
    if (Math.abs(s.x - x) > s.br + rad || Math.abs(s.z - z) > s.br + rad) continue;
    for (let ci = 0; ci < s.cols.length; ci++) {
      const c = s.cols[ci];
      if (y > c.y1 - 0.1 || y + 1.6 < c.y0) continue;
      const cx = clamp(x, c.x0, c.x1), cz = clamp(z, c.z0, c.z1), dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
      if (d2 < rad * rad) {
        if (d2 > 1e-8) { const d = Math.sqrt(d2); x = cx + dx / d * rad; z = cz + dz / d * rad; }
        else { const l = x - c.x0, r = c.x1 - x, t = z - c.z0, b = c.z1 - z, m = Math.min(l, r, t, b); if (m === l) x = c.x0 - rad; else if (m === r) x = c.x1 + rad; else if (m === t) z = c.z0 - rad; else z = c.z1 + rad; }
        hit = s;
      }
    }
  }
  if (withRes) {
    queryRes(x, z, rad + 1.6, (r) => {
      if (r.removed || r.r <= 0) return;
      const dx = x - r.x, dz = z - r.z, d2 = dx * dx + dz * dz, m = rad + r.r;
      if (d2 < m * m) { const d = Math.sqrt(d2) || 0.001; x = r.x + dx / d * m; z = r.z + dz / d * m; }
    });
  }
  COL.x = x; COL.z = z; COL.hit = hit; return COL;
}
function waterAhead(maxD) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  for (let d = 1.5; d <= maxD; d += 0.5) { const x = P.x + fx * d, z = P.z + fz * d; if (getH(x, z) < -0.3) return { x, z, d, fresh: isFresh(x, z) }; }
  return null;
}

/* ===================================================================
   13. SURVIVAL ACTIONS: eat, drink, hurt, die
   =================================================================== */
function hurtPlayer(amt, cause, silent) {
  if (P.dead || P.sleeping || G.mode !== 'playing') return;
  P.health -= amt;
  if (!silent) { P.hurtT = 0.5; P.shake = Math.min(0.6, P.shake + amt * 0.02); Snd.hurt(); const f = $('fx-damage'); if (f) { f.style.opacity = '1'; setTimeout(() => { f.style.opacity = '0'; }, 160); } }
  if (P.health <= 0) { P.health = 0; die(cause); }
}
function die(cause) {
  if (P.dead) return;
  P.dead = true; P.cause = cause || 'succumbed to the island'; G.mode = 'dead';
  closePanels(true); try { document.exitPointerLock(); } catch (e) { /* ignore */ }
  $('death-cause').textContent = 'You ' + P.cause + '.';
  $('death-stats').textContent = 'Survived ' + G.day + ' day' + (G.day > 1 ? 's' : '') + ' · ' + G.kills + ' animal' + (G.kills === 1 ? '' : 's') + ' hunted';
  show('menu-death', true); hide('hud'); hide('mobile');
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
}
function consume(i) {
  const s = inv[i]; if (!s) return; const it = ITEMS[s.id]; if (!it.food) return; const f = it.food;
  if (f.hunger && !f.thirst && !f.health && P.hunger >= 97) { notify("You're not hungry."); return; }
  if (f.thirst && !f.hunger && !f.health && P.thirst >= 97) { notify("You're not thirsty."); return; }
  if (f.health > 0 && !f.hunger && !f.thirst && P.health >= 99) { notify('You are already healthy.'); return; }
  if (f.hunger) P.hunger = clamp(P.hunger + f.hunger, 0, 100);
  if (f.thirst) P.thirst = clamp(P.thirst + f.thirst, 0, 100);
  if (f.health > 0) P.health = clamp(P.health + f.health, 0, 100);
  if (f.health < 0) { notify('That made you feel sick…', 'warn'); hurtPlayer(-f.health, 'died of food poisoning'); }
  s.n--; if (s.n <= 0) inv[i] = null;
  if (f.returns) invAdd(f.returns, 1);
  invDirty = true; (f.thirst && !f.hunger ? Snd.drink : Snd.eat)();
}
let drinkCd = 0;
function drinkWater(w) {
  if (drinkCd > 0) return; drinkCd = 0.55;
  if (w.fresh) { if (P.thirst >= 99) { notify("You're not thirsty."); return; } P.thirst = clamp(P.thirst + 14, 0, 100); Snd.drink(); burst(w.x, 0.1, w.z, 0x9fe0ff, 5, 1.5); }
  else { P.thirst = clamp(P.thirst + 3, 0, 100); Snd.drink(); notify('Salt water! It makes you sick.', 'danger'); hurtPlayer(6, 'died from drinking sea water'); }
}
function fillFlask() {
  const w = waterAhead(3.2);
  if (!w) { notify('Face a river or lake to fill your flask.'); return; }
  if (!w.fresh) { notify("That's salt water — find a river.", 'warn'); return; }
  const s = equipped(); if (!s || s.id !== 'flask_empty') return;
  if (invFree('flask_full') < 1 && s.n > 1) { notify('Inventory full.', 'warn'); return; }
  s.n--; if (s.n <= 0) inv[P.sel] = null; invAdd('flask_full', 1); Snd.splash(); notify('Flask filled with fresh water.', 'good'); burst(w.x, 0.1, w.z, 0x9fe0ff, 6, 2);
}

/* ===================================================================
   14. INTERACTION: targeting, gathering, cooking, sleeping
   =================================================================== */
G.target = null;
function findTarget() {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  let best = null, bs = 1e9;
  const consider = (kind, obj, x, z, range) => {
    const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz); if (d > range) return;
    const dot = d > 0.01 ? (dx * fx + dz * fz) / d : 1; if (dot < 0 && d > 1.3) return;
    const sc = d - dot * 1.2; if (sc < bs) { bs = sc; best = { kind, obj, d }; }
  };
  queryRes(P.x, P.z, 3.6, (r) => {
    if (r.removed) return; const def = RES_DEF[r.kind]; if (!def.gather && !def.pickup) return;
    consider('res', r, r.x, r.z, (def.pickup ? 2.6 : 2.9) + r.r * 0.6);
  });
  for (const s of structs) { if (Math.abs(s.x - P.x) > 6 || Math.abs(s.z - P.z) > 6) continue; consider('struct', s, s.x, s.z, 2.8 + (s.type === 'shelter' ? 1.6 : s.type === 'floor' ? 0.4 : 0)); }
  for (const c of carcasses) consider('carc', c, c.x, c.z, 2.8);
  if (!best && !P.swimming) { const w = waterAhead(2.6); if (w) best = { kind: 'water', obj: w, d: w.d }; }
  G.target = best; return best;
}
function gatherRes(r) {
  const def = RES_DEF[r.kind];
  if (def.pickup) {
    const n = randi(def.pickup.min, def.pickup.max); if (giveItem(def.pickup.item, n) >= n) return;
    hideRes(r); r.respawnAt = G.t + def.respawn; return;
  }
  const g = def.gather;
  if (r.ready > G.t) { notify('Nothing to harvest yet — regrows in ' + fmtTime(r.ready - G.t), 'info'); return; }
  const n = randi(g.min, g.max); if (giveItem(g.item, n) >= n) return;
  r.ready = G.t + g.cd; burst(r.x, r.y + 1.2, r.z, 0x6aae6a, 5, 2);
}
function campfireUse(s) {
  if (s.fuel > 0) {
    for (const id of ['raw_meat', 'raw_fish']) {
      if (invCount(id) > 0) {
        invRemove(id, 1); const left = invAdd(ITEMS[id].cook, 1);
        if (left > 0) { invAdd(id, 1); notify('Inventory full.', 'warn'); return; }
        Snd.sizzle(); notify('Cooked ' + ITEMS[ITEMS[id].cook].name + '!', 'good'); burst(s.x, s.baseY + 0.8, s.z, 0xffb050, 6, 1.5); return;
      }
    }
  }
  const fuelId = invCount('wood') > 0 ? 'wood' : invCount('stick') > 0 ? 'stick' : null;
  if (!fuelId) { notify(s.fuel > 0 ? 'Nothing to cook, and no fuel to add.' : 'You need Wood or Sticks to light the fire.', 'warn'); return; }
  if (s.fuel >= 270) { notify('The fire is well fueled.'); return; }
  invRemove(fuelId, 1); const was = s.fuel > 0; s.fuel = Math.min(300, s.fuel + ITEMS[fuelId].fuel);
  Snd.sizzle(); notify(was ? 'Added fuel to the fire.' : 'The campfire is lit!', 'good');
}
function sleepIn() {
  const night = G.time >= 19 || G.time < 5.5;
  if (!night) { notify('You can only sleep at night (after 19:00).', 'info'); return; }
  if (animals.some((a) => !a.dead && (a.state === 'chase' || a.state === 'attack') && Math.hypot(a.x - P.x, a.z - P.z) < 40)) { notify("You can't sleep — something is hunting you!", 'danger'); return; }
  P.sleeping = true; const f = $('fx-fade'); f.style.opacity = '1';
  setTimeout(() => {
    if (G.time >= 19) G.day++;
    G.time = 6.0; P.stamina = 100; P.health = Math.min(100, P.health + 20); P.hunger = Math.max(5, P.hunger - 12); P.thirst = Math.max(5, P.thirst - 14);
    G.weather.next = 60; saveGame(true); f.style.opacity = '0'; P.sleeping = false; notify('You wake up at dawn, feeling rested.', 'good');
  }, 1400);
}
function interactStruct(s) {
  if (s.type === 'chest') openChest(s);
  else if (s.type === 'campfire') campfireUse(s);
  else if (s.type === 'shelter') sleepIn();
  else upgradeStruct(s);
}
function doInteract() {
  if (G.ui || P.dead || P.sleeping || G.mode !== 'playing') return;
  const t = G.target; if (!t) return;
  if (t.kind === 'res') gatherRes(t.obj);
  else if (t.kind === 'carc') harvestCarcass(t.obj);
  else if (t.kind === 'struct') interactStruct(t.obj);
  else if (t.kind === 'water') drinkWater(t.obj);
}
function doUpgrade() { const t = G.target; if (t && t.kind === 'struct' && !G.ui && !P.sleeping) upgradeStruct(t.obj); }
function doDismantle() { const t = G.target; if (t && t.kind === 'struct' && !G.ui && !P.sleeping) dismantleStruct(t.obj); }

function describeTarget(t) {
  if (!t) return '';
  const K = (k) => '<kbd>' + k + '</kbd> ';
  if (t.kind === 'res') {
    const def = RES_DEF[t.obj.kind], l = def.pickup ? def.pickup.label : def.gather.label;
    if (!def.pickup && t.obj.ready > G.t) return '<span class="muted">' + l.replace(/^\w+ /, '') + ' regrowing… ' + fmtTime(t.obj.ready - G.t) + '</span>';
    return K('E') + l;
  }
  if (t.kind === 'carc') return K('E') + 'Harvest ' + ANIMAL_DEFS[t.obj.type].name + ' carcass';
  if (t.kind === 'water') return t.obj.fresh ? K('E') + 'Drink fresh water' : '<span style="color:#ffb0b0">' + K('E') + 'Drink sea water (unsafe!)</span>';
  const s = t.obj, def = STRUCTS[s.type]; let l1 = '';
  const head = '<b>' + def.tiers[s.tier] + ' ' + def.name + '</b> <span class="muted">' + Math.ceil(s.hp) + '/' + s.maxhp + ' HP</span><br>';
  if (s.type === 'chest') l1 = K('E') + 'Open chest';
  else if (s.type === 'shelter') l1 = K('E') + ((G.time >= 19 || G.time < 5.5) ? 'Sleep until dawn' : 'Sleep (only at night)');
  else if (s.type === 'campfire') {
    const raw = invCount('raw_meat') ? 'raw_meat' : invCount('raw_fish') ? 'raw_fish' : null;
    l1 = s.fuel > 0 ? (raw ? K('E') + 'Cook ' + ITEMS[raw].name + ' <span class="muted">(🔥 ' + fmtTime(s.fuel) + ')</span>' : K('E') + 'Add fuel <span class="muted">(🔥 ' + fmtTime(s.fuel) + ')</span>') : K('E') + 'Light fire (Wood / Sticks)';
  }
  let l2 = '';
  if (s.tier < def.tiers.length - 1) { const cost = def.up[s.tier], ok = canAfford(cost); l2 = '<br>' + K(s.type === 'wall' || s.type === 'floor' ? 'E / U' : 'U') + 'Upgrade → ' + def.tiers[s.tier + 1] + ' <span style="color:' + (ok ? '#aef0ae' : '#ff9a9a') + '">(' + costStr(cost) + ')</span>'; }
  return head + l1 + l2 + '<br><span class="muted">' + K('F') + 'Dismantle</span>';
}

/* ---- carcass harvesting ---- */
function harvestCarcass(c) {
  const def = ANIMAL_DEFS[c.type];
  const meat = randi(Math.max(1, def.meat - 1), def.meat), hide = def.hide ? randi(Math.max(0, def.hide - 1), def.hide) : 0;
  giveItem('raw_meat', meat); if (hide > 0) giveItem('hide', hide);
  scene.remove(c.mesh); const i = carcasses.indexOf(c); if (i >= 0) carcasses.splice(i, 1);
  burst(c.x, 0.5, c.z, 0xb04040, 8, 2.5);
}

/* ===================================================================
   15. COMBAT, CHOPPING, FISHING
   =================================================================== */
function startAction() {
  if (G.ui || P.dead || P.sleeping || G.mode !== 'playing') return;
  if (G.fish.state !== 'idle') { fishAction(); return; }
  const s = equipped(), it = s && ITEMS[s.id];
  if (it) {
    if (it.place) { tryPlace(); return; }
    if (it.tool === 'rod') { castRod(); return; }
    if (it.food) { consume(P.sel); return; }
    if (s.id === 'flask_empty') { fillFlask(); return; }
  }
  melee();
}
function melee() {
  if (P.attackCd > 0 || P.attackT >= 0) return;
  const s = equipped(), it = s && ITEMS[s.id];
  const st = it && it.tool && it.tool !== 'rod' ? it : { dmg: 4, range: 1.9, cd: 0.5, chop: 0, tool: 'hand' };
  P.attackT = 0; P.hitDone = false; P.attackCd = st.cd; P.attackStats = st; P.attackSlot = P.sel; Snd.swing();
}
function doHit() {
  P.hitDone = true; const st = P.attackStats;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  let best = null, bd = 1e9;
  for (const a of animals) {
    if (a.dead) continue;
    const dx = a.x - P.x, dz = a.z - P.z, d = Math.hypot(dx, dz); if (d > st.range + 0.8) continue;
    const dot = (dx * fx + dz * fz) / Math.max(d, 0.01); if (dot < 0.3 && d > 1.3) continue;
    if (Math.abs(a.y - P.y) > 3.2) continue;
    if (d < bd) { bd = d; best = a; }
  }
  if (best) { damageAnimal(best, st.dmg * rand(0.9, 1.15)); if (st.tool !== 'hand') toolWear(P.attackSlot, 1); return; }
  let tree = null, td = 1e9;
  queryRes(P.x, P.z, st.range + 1.8, (r) => {
    if (r.removed) return; const def = RES_DEF[r.kind]; if (!def.chop) return;
    const dx = r.x - P.x, dz = r.z - P.z, dd = Math.hypot(dx, dz), d = dd - r.r; if (d > st.range + 0.3) return;
    const dot = (dx * fx + dz * fz) / Math.max(dd, 0.01); if (dot < 0.3) return; if (d < td) { td = d; tree = r; }
  });
  if (tree) {
    if (!st.chop) { if (G.t - P.lastMsg > 2) { notify('You need an axe to chop trees.', 'info'); P.lastMsg = G.t; } return; }
    chopTree(tree, st.chop); toolWear(P.attackSlot, 1);
  }
}
function chopTree(r, power) {
  r.hp -= power; Snd.chop(); P.shake = Math.min(0.5, P.shake + 0.06);
  burst(r.x + rand(-0.3, 0.3), r.y + 1.4, r.z + rand(-0.3, 0.3), 0x9a6b3a, 7, 3);
  if (r.hp > 0) return;
  const def = RES_DEF[r.kind];
  Object.keys(def.chop).forEach((id) => { const rg = def.chop[id]; giveItem(id, randi(rg[0], rg[1])); });
  Snd.crack(); hideRes(r); r.respawnAt = G.t + def.respawn; burst(r.x, r.y + 3, r.z, 0x3d8c40, 14, 5);
}

// --- fishing
const bobber = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshLambertMaterial({ color: 0xff3a3a }));
bobber.visible = false; scene.add(bobber);
const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
const fishLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xeeeeee })); fishLine.frustumCulled = false; fishLine.visible = false; scene.add(fishLine);
function castRod() {
  const w = waterAhead(9); if (!w) { notify('Face open water to cast your line.'); return; }
  G.fish = { state: 'wait', t: rand(3, 8), bx: w.x, bz: w.z }; bobber.visible = true; fishLine.visible = true; Snd.splash(); burst(w.x, 0.1, w.z, 0x9fe0ff, 6, 2);
}
function endFishing() { G.fish.state = 'idle'; bobber.visible = false; fishLine.visible = false; }
function fishAction() {
  const f = G.fish;
  if (f.state === 'wait') { notify('You reeled in too early.'); endFishing(); return; }
  if (f.state === 'bite') {
    if (Math.random() < 0.9) { giveItem('raw_fish', Math.random() < 0.2 ? 2 : 1); toolWear(P.sel, 1); burst(f.bx, 0.2, f.bz, 0x9fe0ff, 10, 3); }
    else notify('It slipped off the hook!', 'warn');
    endFishing();
  }
}
function updateFishing(dt) {
  const f = G.fish; if (f.state === 'idle') return;
  const s = equipped();
  if (!s || s.id !== 'rod' || Math.hypot(f.bx - P.x, f.bz - P.z) > 13 || P.swimming) { endFishing(); return; }
  f.t -= dt;
  let by = waveY(f.bx, f.bz) + 0.04;
  if (f.state === 'wait') { by += Math.sin(G.t * 3) * 0.03; if (f.t <= 0) { f.state = 'bite'; f.t = 1.4; Snd.bite(); burst(f.bx, 0.1, f.bz, 0xcfefff, 8, 2); } }
  else { by -= 0.12 + Math.abs(Math.sin(G.t * 18)) * 0.1; if (f.t <= 0) { notify('The fish got away…', 'warn'); endFishing(); return; } }
  bobber.position.set(f.bx, by, f.bz);
  const tip = new THREE.Vector3();
  if (PM.rodTip) PM.rodTip.getWorldPosition(tip); else tip.set(P.x, P.y + 1.5, P.z);
  const a = lineGeo.attributes.position.array; a[0] = tip.x; a[1] = tip.y; a[2] = tip.z; a[3] = f.bx; a[4] = by; a[5] = f.bz; lineGeo.attributes.position.needsUpdate = true;
}

/* ===================================================================
   16. PLAYER UPDATE & CAMERA
   =================================================================== */
const keys = {};
const joy = { x: 0, y: 0 };
const touchFlags = { sprint: false, jump: false };
let mouseHeld = false;
function updatePlayer(dt) {
  if (P.sleeping) { P.speed = 0; return; }
  let ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joy.x;
  let iy = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + joy.y;
  if (G.ui) { ix = 0; iy = 0; }
  const il = Math.hypot(ix, iy); if (il > 1) { ix /= il; iy /= il; }
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
  const mx = fx * iy + rx * ix, mz = fz * iy + rz * ix, mag = Math.hypot(mx, mz), moving = mag > 0.05;

  const gh = getH(P.x, P.z);
  P.swimming = gh < -0.85; P.wading = gh < -0.1 && !P.swimming;
  if (P.swimming && !P.wasSwimming) { Snd.splash(); burst(P.x, 0.1, P.z, 0x9fe0ff, 10, 3); }
  P.wasSwimming = P.swimming;

  const wantSprint = (keys.ShiftLeft || keys.ShiftRight || touchFlags.sprint) && moving && !P.swimming && !G.ui;
  const sprinting = wantSprint && P.stamina > 0 && !P.exhausted;
  let speed = P.swimming ? 2.6 : P.wading ? 3.2 : 4.3;
  if (sprinting) speed = 7.6;
  if (P.hunger <= 0 || P.thirst <= 0) speed *= 0.85;

  // stamina
  const storm = G.weather.storm;
  if (sprinting) P.stamina -= 17 * dt;
  else if (P.swimming) P.stamina -= (moving ? 4.5 : 1.8) * dt;
  else P.stamina = Math.min(100, P.stamina + (moving ? 9 : 15) * (1 - storm * 0.3) * dt);
  if (P.stamina <= 0) { P.stamina = 0; if (!P.swimming) P.exhausted = true; }
  if (P.exhausted && P.stamina > 25) P.exhausted = false;
  if (P.swimming && P.stamina <= 0) hurtPlayer(4 * dt, 'drowned', true);
  P.stamina = clamp(P.stamina, 0, 100);

  // horizontal move
  let nx = P.x, nz = P.z;
  if (moving) {
    nx += (mx / mag) * speed * mag * dt; nz += (mz / mag) * speed * mag * dt;
    const ng = groundAt(nx, nz, P.y);
    if (P.grounded && !P.swimming && ng - P.y > 0.85) { nx = P.x; nz = P.z; }
  }
  const col = collide(nx, nz, 0.4, P.y, true); nx = col.x; nz = col.z;
  const rr = Math.hypot(nx, nz); if (rr > 232) { nx *= 232 / rr; nz *= 232 / rr; if (G.t - P.lastMsg > 3) { notify('The open sea is too dangerous to go any further.', 'warn'); P.lastMsg = G.t; } }
  const moved = Math.hypot(nx - P.x, nz - P.z) / Math.max(dt, 0.0001);
  P.speed = lerp(P.speed, moved, Math.min(1, dt * 10));
  P.x = nx; P.z = nz;

  // vertical
  const g = groundAt(P.x, P.z, P.y);
  const jump = (keys.Space || touchFlags.jump) && !G.ui;
  if (P.swimming) {
    const wy = waveY(P.x, P.z) - 0.6; P.y = lerp(P.y, wy, Math.min(1, dt * 7)); P.vy = 0; P.grounded = false;
  } else {
    if (jump && P.grounded && P.stamina > 5) { P.vy = 6.6; P.grounded = false; P.stamina -= 4; Snd.step('grass'); }
    if (P.grounded) { if (g - P.y >= -0.45) P.y = g; else P.grounded = false; }
    if (!P.grounded) {
      P.vy -= 20 * dt; P.y += P.vy * dt;
      if (P.y <= g) { if (P.vy < -11) hurtPlayer((-P.vy - 10) * 4, 'died from a fall'); if (P.vy < -4) { Snd.step('grass'); burst(P.x, g + 0.1, P.z, 0xd9c898, 4, 2); } P.y = g; P.vy = 0; P.grounded = true; }
    }
  }

  // facing
  const aiming = P.attackT >= 0 || G.build.type || G.fish.state !== 'idle' || !P.third || (mouseHeld && !G.ui);
  let target = P.face;
  if (aiming) target = P.yaw + Math.PI; else if (moving) target = Math.atan2(mx, mz);
  P.face += angDiff(P.face, target) * Math.min(1, dt * 13);

  // footsteps
  if (moving && (P.grounded || P.swimming)) {
    P.stepT += dt * (sprinting ? 1.7 : 1) * Math.min(1.3, P.speed / 3);
    if (P.stepT > 0.5) { P.stepT = 0; if (P.swimming || P.wading) { noiseSplash(); } else Snd.step(gh < 1.5 ? 'sand' : 'grass'); }
  }

  // attack timers
  P.attackCd = Math.max(0, P.attackCd - dt); drinkCd = Math.max(0, drinkCd - dt);
  if (P.attackT >= 0) { P.attackT += dt / 0.42; if (!P.hitDone && P.attackT > 0.45) doHit(); if (P.attackT >= 1) P.attackT = -1; }
  if (mouseHeld && !G.ui && P.attackT < 0 && P.attackCd <= 0 && G.fish.state === 'idle') {
    const s = equipped(), it = s && ITEMS[s.id];
    if (!it || it.tool === 'axe' || it.tool === 'spear' || (!it.food && !it.place && it.tool !== 'rod' && s.id !== 'flask_empty')) melee();
  }
  P.hurtT = Math.max(0, P.hurtT - dt); P.shake = Math.max(0, P.shake - dt * 1.5);
}
function noiseSplash() { Snd.step('wood'); if (Math.random() < 0.5) burst(P.x, 0.05, P.z, 0xbfefff, 2, 1.2); }

function animatePlayer(dt) {
  playerGroup.position.set(P.x, P.y, P.z); playerGroup.rotation.y = P.face;
  const sp = P.speed, moving = sp > 0.4, run = sp > 5.2;
  if (moving || P.swimming) P.walkPhase += dt * (P.swimming ? 5 : (run ? 14 : 9) * Math.min(1.1, sp / 4));
  const sw = moving ? Math.sin(P.walkPhase) * (run ? 1.0 : 0.62) : 0;
  PM.legL.rotation.x = sw; PM.legR.rotation.x = -sw;
  PM.armL.rotation.x = -sw * 0.8;
  const s = equipped(), it = s && ITEMS[s.id], holding = !!it && (it.tool || it.food || it.place || s.id === 'flask_empty');
  let rest = holding ? (it.tool === 'rod' ? -0.9 : -0.55) : 0;
  let a = rest + (moving ? sw * 0.5 : 0) + (holding ? 0 : sw * 0.8);
  PM.armR.position.z = 0;
  if (P.swimming) { PM.armL.rotation.x = Math.sin(P.walkPhase) * 1.4 - 1; PM.armR.rotation.x = -Math.sin(P.walkPhase) * 1.4 - 1; a = PM.armR.rotation.x; }
  if (P.attackT >= 0) {
    const t = P.attackT, st = P.attackStats || {};
    if (st.tool === 'spear') { a = -1.5; PM.armR.position.z = Math.sin(clamp(t * 1.4, 0, 1) * Math.PI) * 0.45; }
    else a = t < 0.55 ? lerp(-2.5, -0.25, smooth(0, 0.55, t)) : lerp(-0.25, rest, smooth(0.55, 1, t));
  }
  PM.armR.rotation.x = P.swimming ? PM.armR.rotation.x : a;
  PM.torso.scale.y = 1 + Math.sin(G.t * 2) * 0.012; PM.head.position.y = 1.78 + Math.sin(G.t * 2) * 0.01;
  PM.torso.rotation.z = moving ? Math.sin(P.walkPhase) * 0.04 : 0;
  playerGroup.visible = P.third && !P.dead;
}

const _head = new THREE.Vector3(), _dir = new THREE.Vector3(), _right = new THREE.Vector3(), _tgt = new THREE.Vector3();
function updateCamera() {
  _head.set(P.x, P.y + (P.swimming ? 1.2 : 1.65), P.z);
  camera.rotation.set(P.pitch, P.yaw, 0);
  if (!P.third) camera.position.copy(_head);
  else {
    const cp = Math.cos(P.pitch);
    _dir.set(-Math.sin(P.yaw) * cp, Math.sin(P.pitch), -Math.cos(P.yaw) * cp);
    _right.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
    _tgt.copy(_head).addScaledVector(_right, 0.5);
    let d = P.camDist;
    for (let s = 0.5; s <= P.camDist; s += 0.5) {
      const px = _tgt.x - _dir.x * s, py = _tgt.y - _dir.y * s, pz = _tgt.z - _dir.z * s;
      if (py < groundAt(px, pz, py) + 0.3) { d = Math.max(0.7, s - 0.5); break; }
    }
    camera.position.copy(_tgt).addScaledVector(_dir, -d);
    const gy = getH(camera.position.x, camera.position.z) + 0.3; if (camera.position.y < gy && gy > 0) camera.position.y = gy;
  }
  if (P.shake > 0) { camera.position.x += rand(-1, 1) * P.shake * 0.08; camera.position.y += rand(-1, 1) * P.shake * 0.08; }
  focus.set(P.x, P.y, P.z);
}

/* ===================================================================
   17. ANIMALS
   =================================================================== */
function buildAnimal(type) {
  const g = new THREE.Group(), legs = [];
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
  const add = (geo, c, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat(c)); m.position.set(x, y, z); m.castShadow = true; (parent || g).add(m); return m; };
  if (type === 'shark') {
    const body = add(new THREE.SphereGeometry(1, 8, 6), 0x6a7a88, 0, 0, 0); body.scale.set(0.6, 0.55, 2.0);
    add(new THREE.ConeGeometry(0.28, 0.9, 4), 0x5a6a78, 0, 0.7, -0.1);
    const tail = add(new THREE.ConeGeometry(0.3, 0.9, 4), 0x5a6a78, 0, 0.1, -2.1); tail.rotation.x = -Math.PI / 2;
    add(new THREE.BoxGeometry(0.1, 0.1, 0.1), 0x111111, 0.28, 0.1, 1.4); add(new THREE.BoxGeometry(0.1, 0.1, 0.1), 0x111111, -0.28, 0.1, 1.4);
    return { g, legs, tail };
  }
  const S = { deer: { c: 0x9a6a3a, bl: 1.15, bh: 0.5, bw: 0.4, lh: 0.8 }, boar: { c: 0x4a3a30, bl: 1.0, bh: 0.6, bw: 0.52, lh: 0.4 }, jaguar: { c: 0xc9902c, bl: 1.25, bh: 0.46, bw: 0.42, lh: 0.55 }, croc: { c: 0x3f6a3a, bl: 2.1, bh: 0.3, bw: 0.6, lh: 0.2 } }[type];
  const by = S.lh + S.bh / 2;
  add(new THREE.BoxGeometry(S.bw, S.bh, S.bl), S.c, 0, by, 0);
  const head = add(new THREE.BoxGeometry(S.bw * 0.7, S.bh * 0.75, S.bw * 0.9), S.c, 0, by + S.bh * 0.3, S.bl / 2 + 0.15);
  add(new THREE.BoxGeometry(0.05, 0.05, 0.02), 0x111111, 0.1, by + S.bh * 0.45, S.bl / 2 + 0.58 - (type === 'croc' ? 0.1 : 0));
  add(new THREE.BoxGeometry(0.05, 0.05, 0.02), 0x111111, -0.1, by + S.bh * 0.45, S.bl / 2 + 0.58 - (type === 'croc' ? 0.1 : 0));
  if (type === 'deer') {
    add(new THREE.BoxGeometry(0.14, 0.5, 0.16), S.c, 0, by + 0.35, S.bl / 2 - 0.05); head.position.y += 0.35; head.position.z += 0.05;
    add(new THREE.BoxGeometry(0.03, 0.35, 0.03), 0xd8c8a0, 0.1, by + 0.95, S.bl / 2 + 0.1); add(new THREE.BoxGeometry(0.03, 0.35, 0.03), 0xd8c8a0, -0.1, by + 0.95, S.bl / 2 + 0.1);
    add(new THREE.BoxGeometry(0.12, 0.12, 0.08), 0xf0e8d8, 0, by + 0.1, -S.bl / 2 - 0.04);
  } else if (type === 'boar') {
    add(new THREE.BoxGeometry(0.04, 0.04, 0.2), 0xf0e8d0, 0.12, by + 0.05, S.bl / 2 + 0.45); add(new THREE.BoxGeometry(0.04, 0.04, 0.2), 0xf0e8d0, -0.12, by + 0.05, S.bl / 2 + 0.45);
    add(new THREE.BoxGeometry(0.2, 0.25, 0.4), 0x3a2c24, 0, by + 0.15, S.bl / 2 - 0.2);
  } else if (type === 'jaguar') {
    for (let k = 0; k < 14; k++) add(new THREE.BoxGeometry(0.09, 0.02, 0.09), 0x2a1a0a, rand(-0.18, 0.18), by + S.bh / 2 + 0.005, rand(-0.5, 0.5));
    const tail = add(new THREE.BoxGeometry(0.08, 0.08, 0.7), S.c, 0, by + 0.1, -S.bl / 2 - 0.3); tail.rotation.x = 0.4;
  } else if (type === 'croc') {
    add(new THREE.BoxGeometry(0.4, 0.14, 0.6), 0x365e32, 0, by, S.bl / 2 + 0.45); add(new THREE.BoxGeometry(0.34, 0.2, 1.0), 0x3a5e36, 0, by - 0.02, -S.bl / 2 - 0.5);
    add(new THREE.BoxGeometry(0.2, 0.12, 0.8), 0x365e32, 0, by - 0.02, -S.bl / 2 - 1.2);
    for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.1, 0.06, 0.1), 0x2a4a28, 0, by + S.bh / 2 + 0.02, -0.8 + k * 0.3);
  }
  const lx = S.bw / 2 * 0.8, lz = S.bl / 2 * 0.75;
  [[-lx, lz], [lx, lz], [-lx, -lz], [lx, -lz]].forEach((p, i) => {
    const piv = new THREE.Group(); piv.position.set(p[0], S.lh + 0.05, p[1]);
    add(new THREE.BoxGeometry(0.12, S.lh + 0.05, 0.12), type === 'deer' ? 0x7a5028 : S.c, 0, -(S.lh + 0.05) / 2, 0, piv); g.add(piv); legs.push(piv);
  });
  return { g, legs };
}
function spawnAnimal(type, x, z) {
  const def = ANIMAL_DEFS[type], m = buildAnimal(type);
  const a = { type, def, mesh: m.g, legs: m.legs, tail: m.tail, x, z, y: 0, ang: rand(0, 6.28), hp: def.hp, dead: false, state: 'wander', timer: rand(1, 4), cd: 0, phase: rand(0, 6), spd: 0, curSpd: 0, hurt: 0, lunge: 0, growled: false };
  a.y = animalY(a); m.g.position.set(x, a.y, z); scene.add(m.g); animals.push(a); return a;
}
function findAnimalSpot(type) {
  for (let k = 0; k < 80; k++) {
    let x, z;
    if (type === 'croc') {
      const pts = rivers[Math.floor(Math.random() * rivers.length)], p = pts[Math.floor(rand(0, pts.length - 3))];
      x = p.x + rand(-3, 3); z = p.z + rand(-3, 3); const h = getH(x, z);
      if (!(h < 0.3 && h > -2.2 && sampleGrid(RAW, x, z) > 0.2)) continue;
    } else if (type === 'shark') {
      const a = rand(0, 6.28), r = rand(150, 225); x = Math.cos(a) * r; z = Math.sin(a) * r; if (getH(x, z) > -4) continue;
    } else {
      const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * 150; x = Math.cos(a) * r; z = Math.sin(a) * r; const h = getH(x, z);
      const rg = { deer: [1.5, 10], boar: [2.5, 14], jaguar: [4, 22] }[type]; if (h < rg[0] || h > rg[1] || slopeAt(x, z) > 0.7) continue;
    }
    if (Math.hypot(x - P.x, z - P.z) < 45) continue;
    return { x, z };
  }
  return null;
}
function animalY(a) {
  const h = getH(a.x, a.z);
  if (a.type === 'shark') return waveY(a.x, a.z) - 0.75;
  if (a.type === 'croc' && h < -0.1) return waveY(a.x, a.z) - 0.18;
  return Math.max(h, a.type === 'croc' ? -0.2 : 0);
}
function animalCan(a, x, z) {
  const h = getH(x, z);
  if (a.type === 'shark') return h < -2.2;
  if (a.type === 'croc') return h < 0.9 && h > -2.4 && sampleGrid(RAW, x, z) > -0.2;
  return h > 0.4 && Math.abs(h - a.y) < 1.3;
}
function moveAnimal(a, ang, spd, dt) {
  a.ang += angDiff(a.ang, ang) * Math.min(1, dt * 6);
  if (spd <= 0.01) { a.curSpd = lerp(a.curSpd, 0, Math.min(1, dt * 5)); return; }
  let nx = a.x + Math.sin(a.ang) * spd * dt, nz = a.z + Math.cos(a.ang) * spd * dt;
  if (!animalCan(a, nx, nz)) { a.ang += Math.PI * rand(0.4, 0.9) * (Math.random() < 0.5 ? -1 : 1); a.timer = Math.min(a.timer, 0.4); a.curSpd = 0; return; }
  const c = collide(nx, nz, 0.6, a.y, false);
  if (c.hit && a.state === 'chase' && a.def.sdmg && (c.hit.type === 'wall' || c.hit.type === 'shelter' || c.hit.type === 'floor')) damageStruct(c.hit, a.def.sdmg * dt);
  a.x = c.x; a.z = c.z; a.curSpd = spd;
}
function updateAnimal(a, dt) {
  const def = a.def, dx = P.x - a.x, dz = P.z - a.z, dist = Math.hypot(dx, dz);
  if (dist > 150) return;
  a.cd -= dt; a.timer -= dt; a.hurt = Math.max(0, a.hurt - dt); a.lunge = Math.max(0, a.lunge - dt);
  const safe = !!litFireNear(P.x, P.z, 9), toP = Math.atan2(dx, dz);
  let ang = a.ang, spd = 0;
  const wander = () => {
    if (a.timer <= 0) { a.timer = rand(2, 6); a.spd = Math.random() < 0.45 ? 0 : def.walk; a.wang = rand(0, 6.28); }
    ang = a.wang === undefined ? a.ang : a.wang; spd = a.spd || 0;
  };
  const attack = () => {
    if (dist < def.range && a.cd <= 0 && Math.abs(a.y - P.y) < 2.6 && !P.dead) {
      a.cd = def.cd; a.lunge = 0.3; Snd.growl(def.dmg > 18); hurtPlayer(def.dmg * rand(0.85, 1.15), 'were killed by a ' + def.name.toLowerCase());
    }
  };
  const k = def.kind;
  if (k === 'prey') {
    if (dist < 16 || a.hurt > 0) { a.state = 'flee'; ang = toP + Math.PI + Math.sin(G.t + a.phase) * 0.5; spd = def.run; } else { a.state = 'wander'; wander(); }
  } else if (k === 'neutral') {
    if (a.hurt > 0 && dist < 32 && !safe) { a.state = 'chase'; ang = toP; spd = dist > def.range * 0.8 ? def.run : 0; attack(); } else { a.state = 'wander'; wander(); }
  } else if (k === 'predator') {
    const aggro = (G.time >= 19.5 || G.time < 5 ? 1.6 : 1) * def.aggro;
    if (!safe && (dist < aggro || (a.hurt > 0 && dist < 40)) && !P.dead) {
      if (a.state !== 'chase') { Snd.growl(true); }
      a.state = 'chase'; ang = toP; spd = dist > def.range * 0.8 ? def.run : 0; attack();
    } else if (safe && dist < aggro) { a.state = 'wander'; ang = toP + Math.PI; spd = def.walk; }
    else { a.state = 'wander'; wander(); }
  } else if (k === 'ambush') {
    const nearWater = getH(P.x, P.z) < 0.9;
    if (nearWater && (dist < def.aggro || a.hurt > 0) && !P.dead) { a.state = 'chase'; ang = toP; spd = dist > def.range * 0.8 ? def.run : 0; attack(); }
    else { a.state = 'wander'; if (a.timer <= 0) { a.timer = rand(3, 8); a.spd = Math.random() < 0.7 ? 0 : def.walk; a.wang = rand(0, 6.28); } ang = a.wang === undefined ? a.ang : a.wang; spd = a.spd || 0; }
  } else if (k === 'aquatic') {
    const deep = P.swimming && getH(P.x, P.z) < -1.8;
    if (deep && dist < def.aggro && !P.dead) { a.state = 'chase'; ang = toP; spd = a.cd > def.cd * 0.5 ? def.walk : def.run; attack(); }
    else { a.state = 'wander'; if (a.timer <= 0) { a.timer = rand(3, 8); a.wang = rand(0, 6.28); } ang = a.wang === undefined ? a.ang : a.wang; spd = def.walk; }
  }
  moveAnimal(a, ang, spd, dt);
  a.y = lerp(a.y, animalY(a), Math.min(1, dt * 8));
  a.phase += a.curSpd * dt * 3.2;
  const sw = Math.sin(a.phase) * Math.min(0.8, a.curSpd * 0.25);
  if (a.legs.length === 4) { a.legs[0].rotation.x = sw; a.legs[3].rotation.x = sw; a.legs[1].rotation.x = -sw; a.legs[2].rotation.x = -sw; }
  if (a.tail) a.tail.rotation.y = Math.sin(a.phase * 0.6) * 0.5;
  a.mesh.position.set(a.x + Math.sin(a.ang) * a.lunge * 1.5, a.y, a.z + Math.cos(a.ang) * a.lunge * 1.5);
  a.mesh.rotation.y = a.ang;
}
function damageAnimal(a, dmg) {
  a.hp -= dmg; a.hurt = 20; Snd.hit(); P.shake = Math.min(0.5, P.shake + 0.05);
  burst(a.x, a.y + 0.8, a.z, 0xb02020, 8, 3);
  a.x += Math.sin(P.face) * 0.25; a.z += Math.cos(P.face) * 0.25;
  if (a.hp <= 0) killAnimal(a);
}
function killAnimal(a) {
  a.dead = true; G.kills++;
  const i = animals.indexOf(a); if (i >= 0) animals.splice(i, 1);
  notify(a.def.name + ' defeated!', 'good'); Snd.growl(false);
  if (getH(a.x, a.z) > -0.8 && a.type !== 'shark') {
    a.mesh.rotation.z = Math.PI / 2; a.mesh.position.y = a.y + 0.35; a.legs.forEach((l) => { l.rotation.x = 0; });
    carcasses.push({ type: a.type, x: a.x, z: a.z, mesh: a.mesh, expire: G.t + 160 });
  } else {
    scene.remove(a.mesh); giveItem('raw_meat', a.def.meat);
  }
}
let animalTimer = 0;
function updateAnimals(dt) {
  for (let i = animals.length - 1; i >= 0; i--) updateAnimal(animals[i], dt);
  for (let i = carcasses.length - 1; i >= 0; i--) { if (G.t > carcasses[i].expire) { scene.remove(carcasses[i].mesh); carcasses.splice(i, 1); } }
  animalTimer -= dt;
  if (animalTimer <= 0) {
    animalTimer = 8;
    for (const type of Object.keys(ANIMAL_DEFS)) {
      let n = 0; for (const a of animals) if (a.type === type) n++;
      if (n < ANIMAL_DEFS[type].count) { const sp = findAnimalSpot(type); if (sp) spawnAnimal(type, sp.x, sp.z); }
    }
  }
}

/* ===================================================================
   18. TIME, WEATHER, SURVIVAL
   =================================================================== */
const WT = { clear: { rain: 0, cloud: 0.1, wind: 0.3, storm: 0 }, cloudy: { rain: 0, cloud: 0.62, wind: 0.5, storm: 0 }, rain: { rain: 0.65, cloud: 0.86, wind: 0.8, storm: 0 }, storm: { rain: 1, cloud: 1, wind: 1.4, storm: 1 } };
function setWeather(type) { const W = G.weather, t = WT[type] || WT.clear; W.type = type; W.tRain = t.rain; W.tCloud = t.cloud; W.tWind = t.wind; W.tStorm = t.storm; }
function updateWeather(dt) {
  const W = G.weather; W.next -= dt;
  if (W.next <= 0) {
    W.next = rand(90, 190); const r = Math.random();
    const was = W.type; setWeather(r < 0.42 ? 'clear' : r < 0.68 ? 'cloudy' : r < 0.9 ? 'rain' : 'storm');
    if (G.mode === 'playing' && W.type !== was) { if (W.type === 'rain') notify('Rain is starting to fall…', 'info'); else if (W.type === 'storm') notify('A storm is rolling in! Seek shelter.', 'warn'); else if (W.type === 'clear') notify('The sky is clearing up.', 'info'); }
  }
  const k = Math.min(1, dt * 0.22);
  W.rain += (W.tRain - W.rain) * k; W.cloud += (W.tCloud - W.cloud) * k; W.wind += (W.tWind - W.wind) * k; W.storm += (W.tStorm - W.storm) * k;
  if (W.storm > 0.5) {
    W.bolt = (W.bolt === undefined ? rand(4, 10) : W.bolt) - dt;
    if (W.bolt <= 0) { W.bolt = rand(5, 16); G.lightning = 1; G.thunderIn = rand(0.4, 2.2); }
  }
  if (G.thunderIn > 0) { G.thunderIn -= dt; if (G.thunderIn <= 0) { Snd.thunder(); P.shake = Math.min(0.4, P.shake + 0.15); G.thunderIn = -1; } }
}
function updateTime(dt) { G.time += dt * 24 / DAY_LEN; if (G.time >= 24) { G.time -= 24; G.day++; } }
const warned = { hunger: false, thirst: false, health: false };
function updateSurvival(dt) {
  const run = P.speed > 5.2 ? 1.6 : 1;
  P.hunger = Math.max(0, P.hunger - 0.1 * dt * run); P.thirst = Math.max(0, P.thirst - 0.15 * dt * run * (1 + (1 - G.weather.cloud) * 0.15));
  if (P.hunger <= 0) hurtPlayer(0.7 * dt, 'starved to death', true);
  if (P.thirst <= 0) hurtPlayer(1.2 * dt, 'died of thirst', true);
  if (P.hunger > 50 && P.thirst > 50 && P.health < 100 && !P.dead) P.health = Math.min(100, P.health + ((P.hunger > 80 && P.thirst > 80 ? 1.6 : 0.7) + (G.fireNear > 0.3 ? 0.5 : 0)) * dt);
  const chk = (key, val, lim, msg) => { if (val < lim && !warned[key]) { warned[key] = true; notify(msg, 'warn'); Snd.warn(); } else if (val > lim + 10) warned[key] = false; };
  chk('hunger', P.hunger, 25, "You're getting hungry. Find food!"); chk('thirst', P.thirst, 25, "You're getting thirsty. Find fresh water!"); chk('health', P.health, 30, 'You are badly hurt!');
}
let respawnT = 0;
function updateRespawns(dt) {
  respawnT -= dt; if (respawnT > 0) return; respawnT = 5;
  for (const r of resources) if (r.removed && G.t >= r.respawnAt) showRes(r);
}

/* ===================================================================
   19. SAVE / LOAD / NEW GAME
   =================================================================== */
function serialize() {
  const W = G.weather;
  return {
    v: 1, ts: Date.now(), time: G.time, day: G.day, kills: G.kills, play: G.t,
    weather: { type: W.type, next: W.next, rain: W.rain, cloud: W.cloud, wind: W.wind, storm: W.storm },
    player: { x: P.x, y: P.y, z: P.z, yaw: P.yaw, health: P.health, hunger: P.hunger, thirst: P.thirst, stamina: P.stamina, sel: P.sel },
    inv: inv.map((s) => (s ? { id: s.id, n: s.n, d: s.d } : null)),
    structs: structs.map((s) => ({ t: s.type, x: s.x, z: s.z, r: s.rot, k: s.tier, hp: s.hp, f: s.fuel, inv: s.inv ? s.inv.map((i) => (i ? { id: i.id, n: i.n, d: i.d } : null)) : null })),
    res: resources.filter((r) => r.removed || r.ready > G.t || (r.hp && r.hp < (RES_DEF[r.kind].hp || 0))).map((r) => [r.id, r.removed ? Math.max(0, r.respawnAt - G.t) : 0, Math.max(0, r.ready - G.t), r.hp]),
  };
}
function saveGame(quiet) {
  if (P.dead || (G.mode !== 'playing' && G.mode !== 'paused')) return false;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(serialize())); G.hasSave = true; if (!quiet) notify('Game saved.', 'good'); return true; }
  catch (e) { if (!quiet) notify('Could not save (storage unavailable).', 'danger'); return false; }
}
function clearWorldState() {
  for (const r of resources) { if (r.removed) showRes(r); r.ready = 0; r.hp = (RES_DEF[r.kind] || {}).hp || 0; r.respawnAt = 0; }
  while (structs.length) destroyStruct(structs[0], false);
  for (const a of animals) scene.remove(a.mesh); animals.length = 0;
  for (const c of carcasses) scene.remove(c.mesh); carcasses.length = 0;
  endFishing(); G.openChest = null;
}
function faceInland() { const l = Math.hypot(P.x, P.z) || 1; P.yaw = Math.atan2(P.x / l, P.z / l); P.pitch = -0.25; P.face = P.yaw + Math.PI; }
function resetPlayer() {
  Object.assign(P, { health: 100, hunger: 90, thirst: 90, stamina: 100, exhausted: false, dead: false, cause: '', vy: 0, grounded: true, swimming: false, wasSwimming: false, attackT: -1, attackCd: 0, speed: 0, sleeping: false, shake: 0, sel: 0 });
  P.x = G.spawn.x; P.z = G.spawn.z; P.y = Math.max(getH(P.x, P.z), 0); P.attackStats = {};
  faceInland(); warned.hunger = warned.thirst = warned.health = false; mouseHeld = false;
}
function spawnInitialAnimals() {
  for (const type of Object.keys(ANIMAL_DEFS)) for (let i = 0; i < ANIMAL_DEFS[type].count; i++) { const sp = findAnimalSpot(type); if (sp) spawnAnimal(type, sp.x, sp.z); }
}
function newGame() {
  clearWorldState(); resetPlayer();
  inv = new Array(INV_SIZE).fill(null); G.time = 7.2; G.day = 1; G.kills = 0; G.t = 0; G.fireNear = 0; setWeather('clear'); G.weather.rain = 0; G.weather.cloud = 0.1; G.weather.wind = 0.3; G.weather.storm = 0; G.weather.next = 100;
  invDirty = true; heldId = '__none__'; spawnInitialAnimals();
  notify('You wash ashore on a strange island… Find food, water and shelter.', 'info');
  setTimeout(() => notify('Tip: pick up sticks & stones (E), pull vines from jungle trees, craft an axe (C).', 'info'), 1800);
}
function applySave(d) {
  clearWorldState(); resetPlayer();
  G.time = d.time; G.day = d.day; G.kills = d.kills || 0; G.t = d.play || 0;
  const w = d.weather || {}; setWeather(w.type || 'clear'); Object.assign(G.weather, { next: w.next || 90, rain: w.rain || 0, cloud: w.cloud || 0.1, wind: w.wind || 0.3, storm: w.storm || 0 });
  const p = d.player; P.x = p.x; P.y = p.y; P.z = p.z; P.yaw = p.yaw; P.health = p.health; P.hunger = p.hunger; P.thirst = p.thirst; P.stamina = p.stamina; P.sel = clamp(p.sel || 0, 0, HOTBAR - 1);
  P.face = P.yaw + Math.PI; P.pitch = -0.25;
  inv = new Array(INV_SIZE).fill(null);
  (d.inv || []).forEach((s, i) => { if (s && ITEMS[s.id] && i < INV_SIZE) { inv[i] = { id: s.id, n: s.n }; if (s.d !== undefined && s.d !== null) inv[i].d = s.d; } });
  (d.structs || []).forEach((s) => { if (STRUCTS[s.t]) createStruct(s.t, s.x, s.z, s.r, s.k, { hp: s.hp, fuel: s.f, inv: s.inv }); });
  (d.res || []).forEach((e) => {
    const r = resources[e[0]]; if (!r) return;
    if (e[1] > 0) { hideRes(r); r.respawnAt = G.t + e[1]; }
    r.ready = G.t + (e[2] || 0); if (e[3]) r.hp = e[3];
  });
  invDirty = true; heldId = '__none__'; spawnInitialAnimals();
  notify('Welcome back, castaway. Day ' + G.day + '.', 'info');
}
function readSave() { try { const s = localStorage.getItem(SAVE_KEY); if (!s) return null; const d = JSON.parse(s); return d && d.v === 1 ? d : null; } catch (e) { return null; } }

/* ===================================================================
   20. UI
   =================================================================== */
const show = (id) => { const e = $(id); if (e) e.classList.remove('hidden'); };
const hide = (id) => { const e = $(id); if (e) e.classList.add('hidden'); };
const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
const touchOn = () => settings.touch === 'on' || (settings.touch === 'auto' && isTouch);
function lockPointer() { if (touchOn()) return; try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
function unlockPointer() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }

const statEls = {};
document.querySelectorAll('.stat').forEach((el) => { statEls[el.dataset.s] = { el, fill: el.querySelector('.fill'), val: el.querySelector('.val') }; });
let lastPrompt = '';
const weatherLabel = () => {
  const t = G.weather.type, night = nightFactor > 0.6;
  return t === 'storm' ? '⛈️ Storm' : t === 'rain' ? '🌧️ Rain' : t === 'cloudy' ? '☁️ Cloudy' : night ? '🌙 Clear' : '☀️ Clear';
};
function updateHUD() {
  for (const k of ['health', 'hunger', 'thirst', 'stamina']) {
    const v = P[k], s = statEls[k]; s.fill.style.width = v.toFixed(0) + '%'; s.val.textContent = Math.round(v);
    s.el.classList.toggle('low', k !== 'stamina' && v < 20);
  }
  const hh = Math.floor(G.time), mm = Math.floor((G.time % 1) * 60);
  $('clock-time').textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  $('clock-day').textContent = 'Day ' + G.day; $('clock-weather').textContent = weatherLabel();
  const pr = $('prompt'), html = (G.ui || G.mode !== 'playing' || P.sleeping || G.build.type) ? '' : describeTarget(G.target);
  if (html !== lastPrompt) { lastPrompt = html; pr.innerHTML = html; pr.style.display = html ? 'block' : 'none'; }
  const fh = $('fish-hint'), fs = G.fish.state;
  if (fs === 'idle') fh.style.display = 'none'; else { fh.style.display = 'block'; fh.textContent = fs === 'bite' ? '❗ BITE! Click now!' : '🎣 Waiting for a bite… (click to reel in)'; }
  const tg = G.target && G.target.kind === 'struct';
  $('mb-up').classList.toggle('hidden', !tg); $('mb-dis').classList.toggle('hidden', !tg); $('mb-rot').classList.toggle('hidden', !G.build.type);
  $('fx-under').style.opacity = camera.position.y < waveY(camera.position.x, camera.position.z) - 0.05 && getH(camera.position.x, camera.position.z) < -0.4 ? '1' : '0';
}

// ---- slots
function slotEl(s, i, extra) {
  const d = document.createElement('div'); d.className = 'slot' + (s ? '' : ' empty') + (extra || '');
  if (s) {
    const it = ITEMS[s.id]; d.title = it.name;
    d.innerHTML = '<span>' + it.icon + '</span>' + (s.n > 1 ? '<span class="cnt">' + s.n + '</span>' : '') + (s.d !== undefined && it.dur ? '<div class="dur"><i style="width:' + Math.max(4, (s.d / it.dur) * 100) + '%"></i></div>' : '');
  }
  return d;
}
function renderHotbar() {
  const hb = $('hotbar'); hb.innerHTML = '';
  for (let i = 0; i < HOTBAR; i++) {
    const d = slotEl(inv[i], i, i === P.sel ? ' sel' : '');
    const k = document.createElement('span'); k.className = 'key'; k.textContent = i + 1; d.appendChild(k);
    d.addEventListener('click', () => { P.sel = i; invDirty = true; Snd.click(); });
    hb.appendChild(d);
  }
}
let invSel = null, chestOne = false, craftCat = 'Tools';
function renderInvDetail() {
  const s = invSel !== null ? inv[invSel] : null, it = s && ITEMS[s.id];
  $('inv-d-icon').textContent = it ? it.icon : '';
  $('inv-d-name').textContent = it ? it.name + (s.n > 1 ? ' ×' + s.n : '') : 'Select an item';
  let desc = it ? it.desc : 'Click an item to see details. Click a second slot to swap them.';
  if (it && s.d !== undefined && it.dur) desc += ' Durability: ' + s.d + '/' + it.dur + '.';
  $('inv-d-desc').textContent = desc;
  const use = $('inv-use'); use.disabled = !it || !(it.food || it.tool || it.place || s.id === 'flask_empty');
  use.textContent = it && it.food ? (it.food.thirst && !it.food.hunger ? 'Drink' : 'Eat / Use') : 'Equip';
  $('inv-drop1').disabled = !it; $('inv-dropall').disabled = !it;
}
function renderInvGrid() {
  const g = $('inv-grid'); g.innerHTML = '';
  for (let i = 0; i < INV_SIZE; i++) {
    const d = slotEl(inv[i], i, (i < HOTBAR ? ' hot' : '') + (i === invSel ? ' sel' : '') + (i === P.sel ? ' sel' : ''));
    d.addEventListener('click', () => {
      Snd.click();
      if (invSel === null) { if (inv[i]) invSel = i; }
      else if (invSel === i) invSel = null;
      else { const t = inv[invSel]; inv[invSel] = inv[i]; inv[i] = t; invSel = null; }
      invDirty = true;
    });
    g.appendChild(d);
  }
  renderInvDetail();
}
function equipSlot(i) {
  if (i < HOTBAR) P.sel = i; else { const t = inv[P.sel]; inv[P.sel] = inv[i]; inv[i] = t; invSel = P.sel; }
  invDirty = true;
}
function renderCraft() {
  const tabs = $('craft-tabs'); tabs.innerHTML = '';
  ['Tools', 'Survival', 'Building'].forEach((c) => {
    const t = document.createElement('div'); t.className = 'tab' + (c === craftCat ? ' on' : ''); t.textContent = c;
    t.addEventListener('click', () => { craftCat = c; Snd.click(); invDirty = true; }); tabs.appendChild(t);
  });
  const list = $('craft-list'); list.innerHTML = '';
  RECIPES.filter((r) => r.cat === craftCat).forEach((r) => {
    const it = ITEMS[r.out], ok = canAfford(r.cost), el = document.createElement('div'); el.className = 'recipe';
    const chips = Object.keys(r.cost).map((k) => { const have = invCount(k), good = have >= r.cost[k]; return '<span class="chip ' + (good ? 'ok' : 'no') + '">' + ITEMS[k].icon + ' ' + have + '/' + r.cost[k] + '</span>'; }).join('');
    el.innerHTML = '<div class="ri">' + it.icon + '</div><div><div class="rn">' + it.name + (r.n > 1 ? ' ×' + r.n : '') + '</div><div class="rd">' + it.desc + '</div><div class="rc">' + chips + '</div></div>';
    const b = document.createElement('button'); b.className = 'btn small primary'; b.textContent = 'Craft'; b.disabled = !ok;
    b.addEventListener('click', () => craft(r)); el.appendChild(b); list.appendChild(el);
  });
}
function craft(r) {
  if (!canAfford(r.cost)) { notify('Missing materials.', 'warn'); return; }
  if (invFree(r.out) < r.n) { notify('Not enough inventory space.', 'warn'); return; }
  pay(r.cost); invAdd(r.out, r.n); Snd.craft(); notify('Crafted ' + ITEMS[r.out].name + (r.n > 1 ? ' ×' + r.n : '') + '!', 'good');
}
function renderChest() {
  const s = G.openChest; if (!s) return;
  $('chest-title').textContent = '🧰 ' + STRUCTS.chest.tiers[s.tier] + ' Chest';
  const cg = $('chest-grid'); cg.innerHTML = ''; const ig = $('chest-inv-grid'); ig.innerHTML = '';
  s.inv.forEach((it, i) => { const d = slotEl(it, i); d.addEventListener('click', () => moveStack(s.inv, i, inv)); cg.appendChild(d); });
  inv.forEach((it, i) => { const d = slotEl(it, i, i < HOTBAR ? ' hot' : ''); d.addEventListener('click', () => moveStack(inv, i, s.inv)); ig.appendChild(d); });
  $('chest-mode').textContent = 'Move: ' + (chestOne ? 'one item' : 'whole stack');
}
function moveStack(src, idx, dst) {
  const s = src[idx]; if (!s) return; const it = ITEMS[s.id], cnt = chestOne ? 1 : s.n; let left = cnt;
  if (it.stack > 1) for (const d of dst) { if (left <= 0) break; if (d && d.id === s.id && d.n < it.stack) { const a = Math.min(left, it.stack - d.n); d.n += a; left -= a; } }
  for (let i = 0; i < dst.length && left > 0; i++) { if (!dst[i]) { const a = Math.min(left, it.stack); dst[i] = { id: s.id, n: a }; if (s.d !== undefined) dst[i].d = s.d; left -= a; } }
  const moved = cnt - left; if (moved <= 0) { notify('No room.', 'warn'); return; }
  s.n -= moved; if (s.n <= 0) src[idx] = null; invDirty = true; Snd.click();
}
function refreshUI() {
  if (!invDirty) return; invDirty = false;
  renderHotbar();
  if (G.ui === 'inv') renderInvGrid(); else if (G.ui === 'craft') renderCraft(); else if (G.ui === 'chest') renderChest();
}

// ---- panels / menus
const PANELS = ['panel-inv', 'panel-craft', 'panel-chest'];
function openPanel(name) {
  if (G.mode !== 'playing' || P.sleeping) return;
  G.ui = name; mouseHeld = false; PANELS.forEach(hide); show('panel-' + name); invDirty = true; invSel = null; unlockPointer(); Snd.click();
}
function closePanels(silent) {
  PANELS.forEach(hide); const was = G.ui; G.ui = null; G.openChest = null;
  if (!silent && was && G.mode === 'playing') lockPointer();
}
function openChest(s) { G.openChest = s; openPanel('chest'); }
function togglePanel(name) { if (G.ui === name) closePanels(); else if (!G.ui) openPanel(name); else { closePanels(true); openPanel(name); } }
let overlayFrom = 'main';
function openPause() {
  if (G.mode !== 'playing' || G.ui) return;
  G.mode = 'paused'; mouseHeld = false; show('menu-pause'); unlockPointer(); saveGame(true);
}
function resumeGame() { hide('menu-pause'); hide('menu-settings'); hide('menu-help'); if (G.mode === 'paused') { G.mode = 'playing'; lockPointer(); } }
function showMainMenu() {
  G.mode = 'menu'; ['hud', 'mobile', 'menu-pause', 'menu-settings', 'menu-help', 'menu-death'].forEach(hide); PANELS.forEach(hide); G.ui = null;
  G.hasSave = !!readSave(); $('m-continue').classList.toggle('hidden', !G.hasSave); show('menu-main'); unlockPointer();
}
function startPlaying() {
  ['menu-main', 'menu-pause', 'menu-settings', 'menu-help', 'menu-death'].forEach(hide); show('hud'); if (touchOn()) show('mobile'); else hide('mobile');
  $('controls-hint').style.display = touchOn() ? 'none' : '';
  G.mode = 'playing'; G.ui = null; invDirty = true; lockPointer(); Snd.init(); Snd.setVol(); applyQuality();
}
function openOverlay(id, from) { overlayFrom = from; ['menu-main', 'menu-pause'].forEach(hide); show(id); if (id === 'menu-settings') syncSettingsUI(); }
function closeOverlay() { hide('menu-settings'); hide('menu-help'); show(overlayFrom === 'pause' ? 'menu-pause' : 'menu-main'); }

// ---- settings
function syncSettingsUI() {
  const set = (id, v, fmt) => { $('s-' + id).value = v; const o = $('o-' + id); if (o) o.textContent = fmt ? fmt(v) : v; };
  set('master', settings.master, (v) => Math.round(v * 100) + '%'); set('ambient', settings.ambient, (v) => Math.round(v * 100) + '%'); set('sfx', settings.sfx, (v) => Math.round(v * 100) + '%');
  set('sens', settings.sens, (v) => (+v).toFixed(1) + '×'); set('fov', settings.fov, (v) => v + '°');
  $('s-quality').value = settings.quality; $('s-shadows').checked = !!settings.shadows; $('s-invert').checked = !!settings.invert; $('s-fps').checked = !!settings.fps; $('s-touch').value = settings.touch;
}
function bindSettings() {
  const num = (id, key, fmt) => $('s-' + id).addEventListener('input', (e) => { settings[key] = parseFloat(e.target.value); $('o-' + id).textContent = fmt(settings[key]); saveSettings(); Snd.setVol(); applyQuality(); });
  num('master', 'master', (v) => Math.round(v * 100) + '%'); num('ambient', 'ambient', (v) => Math.round(v * 100) + '%'); num('sfx', 'sfx', (v) => Math.round(v * 100) + '%');
  num('sens', 'sens', (v) => v.toFixed(1) + '×'); num('fov', 'fov', (v) => v + '°');
  $('s-quality').addEventListener('change', (e) => { settings.quality = e.target.value; saveSettings(); applyQuality(); });
  $('s-shadows').addEventListener('change', (e) => { settings.shadows = e.target.checked; saveSettings(); applyQuality(); });
  $('s-invert').addEventListener('change', (e) => { settings.invert = e.target.checked; saveSettings(); });
  $('s-fps').addEventListener('change', (e) => { settings.fps = e.target.checked; saveSettings(); $('fps').style.display = settings.fps ? 'block' : 'none'; });
  $('s-touch').addEventListener('change', (e) => { settings.touch = e.target.value; saveSettings(); });
  $('s-reset').addEventListener('click', () => { settings = Object.assign({}, defaultSettings); saveSettings(); syncSettingsUI(); Snd.setVol(); applyQuality(); $('fps').style.display = 'none'; });
  $('s-back').addEventListener('click', () => { Snd.click(); closeOverlay(); });
  $('h-back').addEventListener('click', () => { Snd.click(); closeOverlay(); });
}

function bindMenus() {
  const click = (id, fn) => $(id).addEventListener('click', () => { Snd.init(); Snd.click(); fn(); });
  click('m-new', () => { if (readSave() && !confirm('Start a new game? Your saved progress will be overwritten.')) return; newGame(); startPlaying(); saveGame(true); });
  click('m-continue', () => { const d = readSave(); if (!d) { notify('No saved game found.', 'warn'); return; } applySave(d); startPlaying(); });
  click('m-help', () => openOverlay('menu-help', 'main')); click('m-settings', () => openOverlay('menu-settings', 'main'));
  click('m-wipe', () => { if (confirm('Delete your saved game permanently?')) { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } showMainMenu(); notify('Save deleted.', 'info'); } });
  click('p-resume', resumeGame);
  click('p-inv', () => { resumeGame(); openPanel('inv'); }); click('p-craft', () => { resumeGame(); openPanel('craft'); });
  click('p-save', () => { saveGame(false); }); click('p-help', () => openOverlay('menu-help', 'pause')); click('p-settings', () => openOverlay('menu-settings', 'pause'));
  click('p-main', () => { saveGame(true); showMainMenu(); });
  click('d-respawn', () => {
    // your base, chests and the world persist — only your backpack is lost
    endFishing(); G.openChest = null; resetPlayer(); inv = new Array(INV_SIZE).fill(null); invDirty = true; heldId = '__none__'; G.fireNear = 0;
    startPlaying(); notify('You wake up on the beach, weak but alive. Your backpack is gone.', 'info'); saveGame(true);
  });
  click('d-main', () => showMainMenu());
  $('btn-inv').addEventListener('click', () => { Snd.init(); togglePanel('inv'); }); $('btn-craft').addEventListener('click', () => { Snd.init(); togglePanel('craft'); }); $('btn-pause').addEventListener('click', () => openPause());
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closePanels()));
  $('inv-use').addEventListener('click', () => {
    const s = invSel !== null ? inv[invSel] : null; if (!s) return; const it = ITEMS[s.id];
    if (it.food) { consume(invSel); invDirty = true; } else equipSlot(invSel);
  });
  $('inv-drop1').addEventListener('click', () => { const s = invSel !== null ? inv[invSel] : null; if (!s) return; s.n--; if (s.n <= 0) { inv[invSel] = null; invSel = null; } invDirty = true; Snd.click(); });
  $('inv-dropall').addEventListener('click', () => { if (invSel === null || !inv[invSel]) return; inv[invSel] = null; invSel = null; invDirty = true; Snd.click(); });
  $('chest-mode').addEventListener('click', () => { chestOne = !chestOne; invDirty = true; });
}

/* ===================================================================
   21. INPUT
   =================================================================== */
function bindInput() {
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') { if (e.code === 'Escape') e.target.blur(); return; }
    if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    keys[e.code] = true; Snd.resume();
    if (e.repeat) return;
    if (G.mode === 'paused') { if (e.code === 'Escape') { if (!$('menu-settings').classList.contains('hidden') || !$('menu-help').classList.contains('hidden')) closeOverlay(); else resumeGame(); } return; }
    if (G.mode !== 'playing') return;
    if (e.code === 'Escape') { if (G.ui) closePanels(); else openPause(); return; }
    if (e.code === 'Tab' || e.code === 'KeyI') { togglePanel('inv'); return; }
    if (e.code === 'KeyC') { togglePanel('craft'); return; }
    if (G.ui) return;
    if (e.code === 'KeyE') doInteract();
    else if (e.code === 'KeyF') doDismantle();
    else if (e.code === 'KeyU') doUpgrade();
    else if (e.code === 'KeyR') { G.build.rot = (G.build.rot + 1) % 4; Snd.click(); }
    else if (e.code === 'KeyV') { P.third = !P.third; }
    else if (e.code >= 'Digit1' && e.code <= 'Digit6') { P.sel = parseInt(e.code.slice(5), 10) - 1; invDirty = true; Snd.click(); }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseHeld = false; });
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas || G.mode !== 'playing' || G.ui) return;
    const s = 0.0022 * settings.sens;
    P.yaw -= e.movementX * s; P.pitch -= e.movementY * s * (settings.invert ? -1 : 1); P.pitch = clamp(P.pitch, -1.35, 1.15);
  });
  canvas.addEventListener('mousedown', (e) => {
    Snd.init(); Snd.resume();
    if (G.mode !== 'playing' || G.ui) return;
    if (!touchOn() && document.pointerLockElement !== canvas) { lockPointer(); return; }
    if (e.button === 0) { mouseHeld = true; startAction(); }
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) mouseHeld = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('wheel', (e) => {
    if (G.mode !== 'playing' || G.ui) return;
    P.sel = (P.sel + (e.deltaY > 0 ? 1 : -1) + HOTBAR) % HOTBAR; invDirty = true;
  }, { passive: true });
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && G.mode === 'playing' && !G.ui && !P.sleeping && !P.dead) openPause();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (G.mode === 'playing' && !G.ui) openPause(); else saveGame(true); } });
  window.addEventListener('pagehide', () => saveGame(true));

  // ---- touch: look
  let lookId = null, lx = 0, ly = 0;
  canvas.addEventListener('touchstart', (e) => {
    Snd.init(); if (G.mode !== 'playing' || G.ui) return;
    for (const t of e.changedTouches) if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; }
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) if (t.identifier === lookId) {
      const s = 0.0055 * settings.sens; P.yaw -= (t.clientX - lx) * s; P.pitch -= (t.clientY - ly) * s * (settings.invert ? -1 : 1); P.pitch = clamp(P.pitch, -1.35, 1.15); lx = t.clientX; ly = t.clientY;
    }
    e.preventDefault();
  }, { passive: false });
  const endLook = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
  canvas.addEventListener('touchend', endLook); canvas.addEventListener('touchcancel', endLook);

  // ---- touch: joystick
  const joyEl = $('joy'), knob = $('joy-knob'); let joyId = null;
  const joyMove = (t) => {
    const r = joyEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2;
    let dx = (t.clientX - cx) / R, dy = (t.clientY - cy) / R; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    joy.x = Math.abs(dx) < 0.12 ? 0 : dx; joy.y = Math.abs(dy) < 0.12 ? 0 : -dy; knob.style.transform = 'translate(' + dx * R * 0.55 + 'px,' + dy * R * 0.55 + 'px)';
  };
  joyEl.addEventListener('touchstart', (e) => { e.preventDefault(); Snd.init(); for (const t of e.changedTouches) if (joyId === null) { joyId = t.identifier; joyMove(t); } }, { passive: false });
  joyEl.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === joyId) joyMove(t); }, { passive: false });
  const joyEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === joyId) { joyId = null; joy.x = 0; joy.y = 0; knob.style.transform = ''; } };
  joyEl.addEventListener('touchend', joyEnd); joyEl.addEventListener('touchcancel', joyEnd);

  // ---- touch: buttons
  const hold = (id, down, up) => {
    const el = $(id); const d = (e) => { e.preventDefault(); Snd.init(); down(); }; const u = (e) => { e.preventDefault(); if (up) up(); };
    el.addEventListener('pointerdown', d); el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u); el.addEventListener('pointerleave', u);
  };
  hold('mb-act', () => { mouseHeld = true; startAction(); }, () => { mouseHeld = false; });
  hold('mb-use', () => doInteract()); hold('mb-up', () => doUpgrade()); hold('mb-dis', () => doDismantle());
  hold('mb-rot', () => { G.build.rot = (G.build.rot + 1) % 4; }); hold('mb-view', () => { P.third = !P.third; });
  hold('mb-jump', () => { touchFlags.jump = true; }, () => { touchFlags.jump = false; });
  hold('mb-sprint', () => { touchFlags.sprint = !touchFlags.sprint; $('mb-sprint').classList.toggle('on', touchFlags.sprint); });
}

/* ===================================================================
   22. MAIN LOOP
   =================================================================== */
function updateAudio() {
  const W = G.weather, h = G.mode === 'menu' ? 3 : getH(P.x, P.z);
  const under = camera.position.y < 0.05 && getH(camera.position.x, camera.position.z) < -0.4;
  Snd.update(G.lastDt || 0.016, {
    ocean: clamp(1 - h / 16, 0.06, 1) * (1 + W.storm * 0.3), wind: W.wind * 0.5 + (h > 8 ? 0.2 : 0), rain: W.rain, night: nightFactor, day: dayFactor,
    inland: smooth(1.5, 6, h) * (1 - smooth(18, 30, h)), fire: G.fireNear || 0, under,
  });
}
function updateEnvironment(dt) {
  swayU.time.value = G.t + G.frame * 0.0001 + performance.now() * 0.001; swayU.wind.value = 0.35 + G.weather.wind * 0.8;
  updateSky(dt); updateWater(dt); updateRain(dt); updateParticles(dt); updateAudio();
}
let lastT = performance.now(), fpsAcc = 0, fpsN = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now; G.frame++; G.lastDt = dt;
  fpsAcc += dt; fpsN++; if (fpsAcc >= 0.5) { G.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; if (settings.fps) $('fps').textContent = G.fps + ' FPS'; }
  try {
    if (G.mode === 'playing') {
      G.t += dt;
      updateTime(dt); updateWeather(dt); updatePlayer(dt); updateSurvival(dt); updateAnimals(dt); updateFires(dt); updateFishing(dt); updateRespawns(dt);
      refreshHeld(); updateBuildGhost(); if (!G.ui) findTarget(); else G.target = null;
      animatePlayer(dt); updateCamera(); updateEnvironment(dt); refreshUI();
      if (G.frame % 3 === 0) updateHUD();
      G.saveT += dt; if (G.saveT > 30) { G.saveT = 0; saveGame(true); }
    } else if (G.mode === 'menu') {
      G.menuOrbit += dt * 0.05; updateTime(dt * 0.6); updateWeather(dt);
      camera.position.set(Math.cos(G.menuOrbit) * 125, 46, Math.sin(G.menuOrbit) * 125); camera.lookAt(0, 6, 0);
      focus.set(0, 0, 0); updateEnvironment(dt); refreshUI();
    } else if (G.mode === 'paused') {
      updateEnvironment(0); refreshUI();
    } else if (G.mode === 'dead') {
      updateTime(dt); updateWeather(dt); updateAnimals(dt); animatePlayer(dt); updateCamera(); updateEnvironment(dt);
    }
    renderer.render(scene, camera);
  } catch (err) {
    console.error(err);
    if (!G.errShown) { G.errShown = true; notify('Error: ' + err.message, 'danger'); }
  }
}

/* ===================================================================
   23. BOOT
   =================================================================== */
async function boot() {
  applyQuality(); setProg(0.01, 'Shaping the island…');
  await genWorld();
  buildPlayerModel(); P.attackStats = {};
  P.x = G.spawn.x; P.z = G.spawn.z; P.y = Math.max(getH(P.x, P.z), 0); faceInland();
  bindSettings(); bindMenus(); bindInput(); syncSettingsUI();
  $('fps').style.display = settings.fps ? 'block' : 'none';
  setWeather('clear'); G.weather.next = 100;
  renderHotbar();
  setProg(1, 'Ready!');
  await tick();
  hide('loading'); showMainMenu();
  requestAnimationFrame(loop);
}
boot().catch((err) => {
  console.error(err);
  const t = $('loading-text'); if (t) t.textContent = 'Error while loading: ' + err.message;
});

})();