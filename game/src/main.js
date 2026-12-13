// Senja Tactics — Hold the Last Fort.
// An original turn-based tactics game in plain static files: no libraries, no
// network, no image or audio assets. Two forces meet at dusk on a 12x9 terrain
// grid split by a river. Every unit acts in initiative (SPD) order — the turn
// ribbon across the top always shows who is next. On your unit's turn: click a
// blue tile to move (hovering previews the red attack range from that tile),
// then click a red-ringed enemy to strike, a green-ringed ally to heal, or
// WAIT. Forest and hills grant defence, the fort heals, archers cannot shoot
// point-blank, mages splash, and every defender who can reach you counters.
// Defeat the whole enemy force, Warlord included, before your squad falls.
// Seeded runs: ?seed=42. Screenshot staging: ?shot=cover|attack|enemy|victory.

const W = 1280, H = 800;
const COLS = 12, ROWS = 9, TILE = 62;
const BX = 24, BY = 124;               // board origin
const PX = 792, PW = 464;              // right panel
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

// ---------- seeded random ----------
let seed = (parseInt(params.get('seed') || '20261213', 10) >>> 0) || 1;
function rnd() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));

// ---------- terrain ----------
const MAP = [
  '.F.H.~.F..H.',
  'F...H~..F...',
  '..F..~.H..F.',
  '.H...~...F..',
  'K.RR.=.RR.V.',
  '.H...~..H...',
  '..F..~.F..H.',
  'F...H~...F..',
  '.F.H.~.F..H.',
];
const TERRAIN = {
  '.': { name: 'Plain', cost: 1, def: 0, avo: 0 },
  'R': { name: 'Road', cost: 1, def: 0, avo: 0 },
  '=': { name: 'Bridge', cost: 1, def: 0, avo: 0 },
  'F': { name: 'Forest', cost: 2, def: 2, avo: 15 },
  'H': { name: 'Hill', cost: 2, def: 1, avo: 10 },
  '~': { name: 'River', cost: 99, def: 0, avo: 0 },
  'K': { name: 'Fort', cost: 1, def: 3, avo: 10, heal: 4 },
  'V': { name: 'Village', cost: 1, def: 2, avo: 10, heal: 3 },
};
const terrainAt = (x, y) => TERRAIN[MAP[y][x]] || TERRAIN['.'];
const inBoard = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const key = (x, y) => x + ',' + y;

// ---------- units ----------
const CLASSES = {
  knight:  { label: 'Knight',  hp: 30, atk: 11, def: 5, mov: 4, rng: [1, 1], spd: 6, weapon: 'Dawnblade' },
  spear:   { label: 'Spearman', hp: 26, atk: 10, def: 4, mov: 5, rng: [1, 1], spd: 8, weapon: 'Long spear' },
  archer:  { label: 'Archer',  hp: 20, atk: 10, def: 2, mov: 5, rng: [2, 3], spd: 9, weapon: 'Longbow' },
  mage:    { label: 'Mage',    hp: 18, atk: 12, def: 1, mov: 4, rng: [1, 2], spd: 7, weapon: 'Ember tome' },
  cleric:  { label: 'Cleric',  hp: 21, atk: 7,  def: 3, mov: 5, rng: [1, 2], spd: 8, weapon: 'Mend staff', healer: true },
  raider:  { label: 'Raider',  hp: 24, atk: 10, def: 3, mov: 5, rng: [1, 1], spd: 8, weapon: 'Cutlass' },
  brute:   { label: 'Brute',   hp: 36, atk: 13, def: 4, mov: 4, rng: [1, 1], spd: 4, weapon: 'War maul' },
  hexer:   { label: 'Hexer',   hp: 19, atk: 11, def: 1, mov: 4, rng: [1, 2], spd: 7, weapon: 'Hex rod' },
  warlord: { label: 'Warlord', hp: 40, atk: 14, def: 6, mov: 4, rng: [1, 1], spd: 5, weapon: 'Nightbrand' },
};
let nextId = 1;
function makeUnit(side, cls, name, x, y, tint) {
  const c = CLASSES[cls];
  return { id: nextId++, side, cls, name, x, y, tint, hp: c.hp, maxHp: c.hp,
    atk: c.atk, def: c.def, mov: c.mov, rng: c.rng, spd: c.spd,
    label: c.label, weapon: c.weapon, healer: !!c.healer,
    acted: false, alive: true, px: 0, py: 0, lunge: 0, flash: 0 };
}

let units = [], queue = [], active = null, round = 1;
let phase = 'move';            // move | action | anim | enemy | over
let reachable = new Map();     // key -> cost, for the active unit
let hover = null, cursor = { x: 2, y: 4 };
let preMove = null;            // {x,y} for undo
let log = [], floaters = [], particles = [], slashes = [];
let banner = null, helpOpen = false, muted = false;
let kos = 0, startedAt = 0, winner = null;
let buttons = [];

function freshSquad() {
  nextId = 1;
  units = [
    makeUnit('player', 'knight', 'Bara', 1, 4, '#3f7fbf'),
    makeUnit('player', 'spear', 'Sena', 2, 3, '#2e9e8f'),
    makeUnit('player', 'archer', 'Lila', 1, 2, '#57a047'),
    makeUnit('player', 'mage', 'Nara', 1, 6, '#8b5cc7'),
    makeUnit('player', 'cleric', 'Tia', 2, 5, '#e0a83c'),
    makeUnit('enemy', 'raider', 'Rook', 9, 2, '#b8452e'),
    makeUnit('enemy', 'raider', 'Vex', 9, 6, '#b8452e'),
    makeUnit('enemy', 'brute', 'Ghor', 8, 4, '#8e3324'),
    makeUnit('enemy', 'archer', 'Mira', 10, 1, '#c25a35'),
    makeUnit('enemy', 'hexer', 'Sable', 10, 7, '#6e3a5e'),
    makeUnit('enemy', 'spear', 'Dain', 8, 7, '#a03d2a'),
    makeUnit('enemy', 'warlord', 'Kargath', 10, 4, '#571f2b'),
  ];
  for (const u of units) { u.px = u.x; u.py = u.y; }
}
const alive = (side) => units.filter(u => u.alive && (!side || u.side === side));
const unitAt = (x, y) => units.find(u => u.alive && u.x === x && u.y === y) || null;
const byName = (n) => units.find(u => u.name === n);

function say(msg) { log.unshift(msg); log = log.slice(0, 5); statusEl.textContent = msg; }

// ---------- movement & ranges ----------
function computeReachable(u) {
  const seen = new Map([[key(u.x, u.y), 0]]);
  const frontier = [{ x: u.x, y: u.y, c: 0 }];
  while (frontier.length) {
    frontier.sort((a, b) => a.c - b.c);
    const cur = frontier.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (!inBoard(x, y)) continue;
      const t = terrainAt(x, y);
      if (t.cost > 90) continue;
      const occ = unitAt(x, y);
      if (occ && occ.side !== u.side) continue;          // cannot pass enemies
      const c = cur.c + t.cost;
      if (c > u.mov) continue;
      if (seen.has(key(x, y)) && seen.get(key(x, y)) <= c) continue;
      seen.set(key(x, y), c);
      frontier.push({ x, y, c });
    }
  }
  // cannot stop on an occupied tile (own start excepted)
  for (const k of [...seen.keys()]) {
    const [x, y] = k.split(',').map(Number);
    const occ = unitAt(x, y);
    if (occ && occ !== u) seen.delete(k);
  }
  return seen;
}
function rangeTiles(u, from) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = Math.abs(x - from.x) + Math.abs(y - from.y);
    if (d >= u.rng[0] && d <= u.rng[1]) tiles.push({ x, y });
  }
  return tiles;
}
const targetsFrom = (u, from) => alive(u.side === 'player' ? 'enemy' : 'player')
  .filter(t => { const d = dist(from, t); return d >= u.rng[0] && d <= u.rng[1]; });
const healTargetsFrom = (u, from) => u.healer
  ? alive(u.side).filter(t => t !== u && t.hp < t.maxHp && dist(from, t) >= 1 && dist(from, t) <= 2)
  : [];

// ---------- combat maths ----------
function forecast(att, def, from) {
  const hillBonus = MAP[from.y][from.x] === 'H' ? 1 : 0;
  const dmg = Math.max(1, att.atk + hillBonus - def.def - terrainAt(def.x, def.y).def);
  const hit = Math.max(55, Math.min(100, 92 - terrainAt(def.x, def.y).avo));
  const dBack = dist(def, from);
  const canCounter = def.alive && dBack >= def.rng[0] && dBack <= def.rng[1];
  const counterDmg = canCounter
    ? Math.max(1, def.atk + (MAP[def.y][def.x] === 'H' ? 1 : 0) - att.def - terrainAt(from.x, from.y).def) : 0;
  return { dmg, hit, canCounter, counterDmg,
    kills: dmg >= def.hp, diesToCounter: canCounter && counterDmg >= att.hp };
}

// ---------- tiny WebAudio synth ----------
let AC = null;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } } if (AC && AC.state === 'suspended') AC.resume(); return AC; }
function tone(freq, dur, type, vol, slideTo, delay) {
  if (muted || SHOT) return;
  const ac = audio(); if (!ac) return;
  const t0 = ac.currentTime + (delay || 0);
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(vol || 0.12, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
const sfx = {
  select: () => tone(660, 0.07, 'triangle', 0.08),
  move: () => { tone(320, 0.09, 'triangle', 0.07, 430); tone(430, 0.09, 'triangle', 0.06, 540, 0.08); },
  hit: () => { tone(180, 0.16, 'sawtooth', 0.14, 70); tone(920, 0.08, 'square', 0.05, 300); },
  miss: () => tone(700, 0.14, 'sine', 0.07, 1400),
  heal: () => [523, 659, 784].forEach((f, i) => tone(f, 0.16, 'sine', 0.09, null, i * 0.09)),
  die: () => tone(220, 0.45, 'triangle', 0.13, 55),
  turn: () => tone(494, 0.1, 'triangle', 0.07),
  win: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, 'triangle', 0.11, null, i * 0.13)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.11, null, i * 0.16)),
};

// ---------- effects ----------
function floater(u, text, colour, big) {
  floaters.push({ x: BX + u.x * TILE + TILE / 2, y: BY + u.y * TILE + 6, text, colour, big: !!big, t: 0, hold: !!SHOT });
}
function burst(u, colour, n) {
  for (let i = 0; i < (n || 14); i++) {
    const a = rnd() * Math.PI * 2, s = 30 + rnd() * 90;
    particles.push({ x: BX + u.x * TILE + TILE / 2, y: BY + u.y * TILE + TILE / 2,
      vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, t: 0, life: 0.5 + rnd() * 0.5, colour, hold: !!SHOT });
  }
}

// ---------- turn flow ----------
function buildQueue() {
  queue = alive().slice().sort((a, b) => b.spd - a.spd || a.id - b.id);
  for (const u of units) u.acted = false;
}
function startRound() {
  buildQueue();
  banner = { text: 'ROUND ' + round, sub: 'Initiative order — fastest acts first', t: 0 };
  say('Round ' + round + ' — ' + alive('player').length + ' heroes vs ' + alive('enemy').length + ' enemies.');
  nextActivation();
}
function nextActivation() {
  if (checkEnd()) return;
  active = queue.find(u => u.alive && !u.acted) || null;
  preMove = null;
  if (!active) { round++; startRound(); return; }
  cursor = { x: active.x, y: active.y };
  reachable = computeReachable(active);
  if (active.side === 'player') {
    phase = 'move';
    say(active.name + ' the ' + active.label + ' — click a blue tile to move (MOV ' + active.mov + '), or WAIT.');
    sfx.turn();
  } else {
    phase = 'enemy';
    say('Enemy turn — ' + active.name + ' the ' + active.label + ' advances…');
    if (!SHOT) setTimeout(() => enemyAct(active), 650);
  }
}
function endActivation() {
  if (!active) return;
  const t = terrainAt(active.x, active.y);
  if (t.heal && active.alive && active.hp < active.maxHp) {
    const healed = Math.min(t.heal, active.maxHp - active.hp);
    active.hp += healed; floater(active, '+' + healed, '#7be495'); sfx.heal();
    say(active.name + ' rests at the ' + t.name.toLowerCase() + ' and recovers ' + healed + ' HP.');
  }
  active.acted = true;
  active = null;
  if (!SHOT) setTimeout(nextActivation, 380); else nextActivation();
}
function checkEnd() {
  if (winner) return true;
  if (!alive('enemy').length) {
    winner = 'player'; phase = 'over';
    banner = { text: 'VICTORY!', sub: 'The fort holds — the enemy force is broken', t: 0, hold: true };
    say('Victory in ' + round + ' rounds! Every enemy defeated.');
    sfx.win(); return true;
  }
  if (!alive('player').length) {
    winner = 'enemy'; phase = 'over';
    banner = { text: 'DEFEAT', sub: 'The last light falls… press R to try again', t: 0, hold: true };
    say('Defeat — your squad has fallen. Press R to restart.');
    sfx.lose(); return true;
  }
  return false;
}

// ---------- actions ----------
function doMove(u, x, y) {
  preMove = { x: u.x, y: u.y };
  u.x = x; u.y = y; cursor = { x, y };
  sfx.move();
  phase = 'action';
  const foes = targetsFrom(u, u), pals = healTargetsFrom(u, u);
  say(u.name + ' moved. ' + (foes.length ? 'Click a red-ringed enemy to attack' : 'No enemy in range') +
      (pals.length ? ', a green-ringed ally to heal' : '') + ', or WAIT. (U undoes the move.)');
}
function strike(att, def, isCounter, done) {
  const f = forecast(att, def, att);
  att.lunge = 1; att.lungeDx = Math.sign(def.x - att.x); att.lungeDy = Math.sign(def.y - att.y);
  slashes.push({ x: BX + def.x * TILE + TILE / 2, y: BY + def.y * TILE + TILE / 2,
    colour: att.side === 'player' ? '#ffd166' : '#ff7a5c', t: 0, hold: !!SHOT });
  const roll = rnd() * 100;
  if (roll > f.hit) {
    floater(def, 'MISS', '#cfd8ff', true); sfx.miss();
    say(att.name + (isCounter ? ' counters' : ' attacks') + ' ' + def.name + ' — missed!');
  } else {
    const crit = rnd() < 0.1;
    const dmg = crit ? Math.round(f.dmg * 1.5) : f.dmg;
    def.hp -= dmg; def.flash = 1;
    floater(def, (crit ? 'CRIT ' : '') + '-' + dmg, crit ? '#ffd166' : '#ff8a70', true);
    burst(def, crit ? '#ffd166' : '#ff9a7a', crit ? 22 : 14);
    sfx.hit();
    say(att.name + (isCounter ? ' counters' : ' hits') + ' ' + def.name + ' for ' + dmg +
        (crit ? ' (critical!)' : '') + ' — ' + Math.max(0, def.hp) + '/' + def.maxHp + ' HP left.');
    if (att.cls === 'mage' && !isCounter) {           // ember splash
      for (const o of alive(def.side)) {
        if (o !== def && dist(o, def) === 1) {
          o.hp -= 3; floater(o, '-3 splash', '#ffb27a'); burst(o, '#ffb27a', 8);
          if (o.hp <= 0) killUnit(o, att);
        }
      }
    }
    if (def.hp <= 0) killUnit(def, att);
  }
  if (done) { if (SHOT) done(); else setTimeout(done, 620); }
}
function killUnit(u, by) {
  if (!u.alive) return;
  u.alive = false; u.hp = 0;
  burst(u, u.side === 'player' ? '#9fc7ff' : '#ff8a70', 26);
  floater(u, 'KO!', '#ffffff', true);
  if (by && by.side === 'player') kos++;
  say(u.name + ' the ' + u.label + ' is defeated!');
  sfx.die();
}
function doAttack(att, def) {
  phase = 'anim';
  strike(att, def, false, () => {
    if (checkEnd()) return;
    const dBack = dist(def, att);
    if (def.alive && att.alive && dBack >= def.rng[0] && dBack <= def.rng[1]) {
      strike(def, att, true, () => { if (!checkEnd()) endActivation(); });
    } else endActivation();
  });
}
function doHeal(u, ally) {
  phase = 'anim';
  const healed = Math.min(10, ally.maxHp - ally.hp);
  ally.hp += healed;
  floater(ally, '+' + healed, '#7be495', true);
  burst(ally, '#7be495', 16); sfx.heal();
  say(u.name + ' mends ' + ally.name + ' for ' + healed + ' HP (' + ally.hp + '/' + ally.maxHp + ').');
  if (SHOT) endActivation(); else setTimeout(endActivation, 560);
}

// ---------- enemy AI ----------
function enemyAct(u) {
  if (!u.alive || winner) { if (active === u) endActivation(); return; }
  const reach = computeReachable(u);
  let best = null;
  for (const k of reach.keys()) {
    const [x, y] = k.split(',').map(Number);
    const from = { x, y };
    for (const t of targetsFrom(u, from)) {
      const f = forecast(u, t, from);
      let score = f.dmg * (f.hit / 100) + (f.kills ? 40 : 0) + (t.maxHp - t.hp) * 0.25
        - (f.canCounter && !f.kills ? f.counterDmg * 0.7 : 0) + terrainAt(x, y).def * 1.5;
      if (!best || score > best.score) best = { x, y, target: t, score };
    }
  }
  if (!best) {  // advance toward the nearest hero, preferring cover
    const heroes = alive('player');
    let bestScore = -1e9;
    for (const k of reach.keys()) {
      const [x, y] = k.split(',').map(Number);
      const near = Math.min(...heroes.map(h => Math.abs(h.x - x) + Math.abs(h.y - y)));
      const score = -near * 10 + terrainAt(x, y).def * 2 - (reach.get(k) || 0) * 0.1;
      if (score > bestScore) { bestScore = score; best = { x, y, target: null }; }
    }
  }
  const moved = best && (best.x !== u.x || best.y !== u.y);
  if (best) { u.x = best.x; u.y = best.y; }
  if (moved) sfx.move();
  const finish = () => {
    if (best && best.target && best.target.alive) doAttack(u, best.target);
    else { say(u.name + ' advances and holds position.'); endActivation(); }
  };
  if (SHOT) finish(); else setTimeout(finish, moved ? 520 : 260);
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, colour, align, weight) {
  ctx.font = (weight || 600) + ' ' + size + 'px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = colour; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
const tileXY = (x, y) => [BX + x * TILE, BY + y * TILE];

function drawTerrain(now) {
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const [tx, ty] = tileXY(x, y), c = MAP[y][x];
    const even = (x + y) % 2 === 0;
    let base = even ? '#7fa653' : '#74984a';                       // dusk meadow
    if (x >= 6) base = even ? '#8a9a4e' : '#7d8c45';                // enemy side, drier
    if (c === '~') base = '#2e6f9e';
    if (c === 'R' || c === '=') base = '#c2a06b';
    if (c === 'K' || c === 'V') base = '#a8a29a';
    ctx.fillStyle = base; ctx.fillRect(tx, ty, TILE, TILE);
    // speckles, deterministic per tile
    ctx.fillStyle = 'rgba(255,240,200,0.10)';
    for (let i = 0; i < 3; i++) {
      const sx = tx + ((x * 37 + y * 17 + i * 23) % 52) + 5, sy = ty + ((x * 13 + y * 41 + i * 19) % 52) + 5;
      ctx.fillRect(sx, sy, 3, 3);
    }
    if (c === '~') {
      ctx.strokeStyle = 'rgba(190,230,255,0.75)'; ctx.lineWidth = 2.5;
      for (let i = 0; i < 2; i++) {
        const wy = ty + 18 + i * 26 + Math.sin(now / 700 + x + y * 2 + i) * 2;
        ctx.beginPath(); ctx.moveTo(tx + 6, wy);
        ctx.quadraticCurveTo(tx + 20, wy - 6, tx + 32, wy);
        ctx.quadraticCurveTo(tx + 44, wy + 6, tx + TILE - 6, wy); ctx.stroke();
      }
    } else if (c === 'F') {
      for (const [ox, oy, s] of [[18, 34, 1], [42, 28, 0.85], [30, 46, 0.7]]) {
        ctx.fillStyle = '#5d4028'; ctx.fillRect(tx + ox - 2.5, ty + oy, 5, 12);
        ctx.fillStyle = '#2f6b3a';
        ctx.beginPath(); ctx.moveTo(tx + ox, ty + oy - 26 * s);
        ctx.lineTo(tx + ox - 14 * s, ty + oy + 2); ctx.lineTo(tx + ox + 14 * s, ty + oy + 2);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#3c8549';
        ctx.beginPath(); ctx.moveTo(tx + ox, ty + oy - 26 * s);
        ctx.lineTo(tx + ox - 9 * s, ty + oy - 6); ctx.lineTo(tx + ox + 9 * s, ty + oy - 6);
        ctx.closePath(); ctx.fill();
      }
    } else if (c === 'H') {
      ctx.fillStyle = '#9a8a68';
      ctx.beginPath(); ctx.moveTo(tx + 8, ty + 50); ctx.lineTo(tx + 31, ty + 14); ctx.lineTo(tx + 54, ty + 50); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b3a27c';
      ctx.beginPath(); ctx.moveTo(tx + 31, ty + 14); ctx.lineTo(tx + 54, ty + 50); ctx.lineTo(tx + 31, ty + 50); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e8e2d2';
      ctx.beginPath(); ctx.moveTo(tx + 25, ty + 24); ctx.lineTo(tx + 31, ty + 14); ctx.lineTo(tx + 37, ty + 24); ctx.lineTo(tx + 31, ty + 28); ctx.closePath(); ctx.fill();
    } else if (c === 'K') {
      ctx.fillStyle = '#8d877d'; ctx.fillRect(tx + 8, ty + 16, 46, 38);
      ctx.fillStyle = '#6f6a61';
      for (let i = 0; i < 4; i++) ctx.fillRect(tx + 8 + i * 12, ty + 8, 8, 10);
      ctx.fillStyle = '#4a4238'; rr(tx + 24, ty + 34, 14, 20, 6); ctx.fill();
      ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.moveTo(tx + 31, ty + 2); ctx.lineTo(tx + 44, ty + 6); ctx.lineTo(tx + 31, ty + 11); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#5d574e'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(tx + 31, ty + 2); ctx.lineTo(tx + 31, ty + 16); ctx.stroke();
    } else if (c === 'V') {
      ctx.fillStyle = '#d9c8a8'; ctx.fillRect(tx + 12, ty + 30, 38, 24);
      ctx.fillStyle = '#8e4a35';
      ctx.beginPath(); ctx.moveTo(tx + 7, ty + 31); ctx.lineTo(tx + 31, ty + 13); ctx.lineTo(tx + 55, ty + 31); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5d4028'; ctx.fillRect(tx + 26, ty + 40, 10, 14);
      ctx.fillStyle = '#ffd98a'; ctx.fillRect(tx + 16, ty + 37, 7, 7); ctx.fillRect(tx + 40, ty + 37, 7, 7);
    } else if (c === '=') {
      ctx.fillStyle = '#8a6a44';
      for (let i = 0; i < 4; i++) ctx.fillRect(tx + 2, ty + 6 + i * 15, TILE - 4, 9);
      ctx.fillStyle = '#6e5334'; ctx.fillRect(tx + 2, ty + 2, TILE - 4, 5); ctx.fillRect(tx + 2, ty + TILE - 7, TILE - 4, 5);
    } else if (c === 'R') {
      ctx.fillStyle = 'rgba(140,110,70,0.55)';
      ctx.beginPath(); ctx.ellipse(tx + 31, ty + 31, 26, 10, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(30,40,20,0.28)'; ctx.lineWidth = 1;
    ctx.strokeRect(tx + 0.5, ty + 0.5, TILE - 1, TILE - 1);
  }
  // board frame + coordinate letters
  ctx.strokeStyle = '#3a2c4f'; ctx.lineWidth = 4;
  ctx.strokeRect(BX - 2, BY - 2, COLS * TILE + 4, ROWS * TILE + 4);
}

function drawHighlights(now) {
  if (!active || phase === 'over') return;
  const pulse = SHOT ? 0.5 : 0.42 + Math.sin(now / 260) * 0.14;
  if (phase === 'move' && active.side === 'player') {
    for (const k of reachable.keys()) {
      const [x, y] = k.split(',').map(Number), [tx, ty] = tileXY(x, y);
      ctx.fillStyle = 'rgba(64,150,255,' + pulse + ')'; ctx.fillRect(tx + 2, ty + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = 'rgba(190,225,255,0.9)'; ctx.lineWidth = 1.5; ctx.strokeRect(tx + 3, ty + 3, TILE - 6, TILE - 6);
    }
    // attack range previewed from the hovered destination
    const dest = (hover && reachable.has(key(hover.x, hover.y))) ? hover : null;
    if (dest) {
      for (const t of rangeTiles(active, dest)) {
        const [tx, ty] = tileXY(t.x, t.y);
        if (reachable.has(key(t.x, t.y))) {
          ctx.strokeStyle = 'rgba(255,80,60,0.95)'; ctx.lineWidth = 2.5;
          ctx.setLineDash([5, 4]); ctx.strokeRect(tx + 6, ty + 6, TILE - 12, TILE - 12); ctx.setLineDash([]);
        } else {
          ctx.fillStyle = 'rgba(255,70,50,0.38)'; ctx.fillRect(tx + 2, ty + 2, TILE - 4, TILE - 4);
          ctx.strokeStyle = 'rgba(255,150,130,0.8)'; ctx.lineWidth = 1.5; ctx.strokeRect(tx + 3, ty + 3, TILE - 6, TILE - 6);
        }
      }
      const [tx, ty] = tileXY(dest.x, dest.y);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.strokeRect(tx + 2, ty + 2, TILE - 4, TILE - 4);
    }
  }
  if (phase === 'action' && active.side === 'player') {
    for (const t of rangeTiles(active, active)) {
      const [tx, ty] = tileXY(t.x, t.y);
      ctx.fillStyle = 'rgba(255,70,50,0.26)'; ctx.fillRect(tx + 2, ty + 2, TILE - 4, TILE - 4);
    }
  }
  if (phase === 'enemy' && active.side === 'enemy') {
    for (const k of reachable.keys()) {
      const [x, y] = k.split(',').map(Number), [tx, ty] = tileXY(x, y);
      ctx.fillStyle = 'rgba(255,80,60,0.30)'; ctx.fillRect(tx + 2, ty + 2, TILE - 4, TILE - 4);
    }
  }
  // target rings
  if (active.side === 'player' && (phase === 'action' || phase === 'move')) {
    const from = phase === 'action' ? active
      : (hover && reachable.has(key(hover.x, hover.y)) ? hover : active);
    for (const t of targetsFrom(active, from)) ring(t, '#ff4b3a', now);
    if (phase === 'action') for (const t of healTargetsFrom(active, active)) ring(t, '#51e07f', now);
  }
  // cursor
  const [cx, cy] = tileXY(cursor.x, cursor.y);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
  ctx.setLineDash([6, 5]); ctx.strokeRect(cx + 5, cy + 5, TILE - 10, TILE - 10); ctx.setLineDash([]);
}
function ring(u, colour, now) {
  const [tx, ty] = tileXY(u.x, u.y);
  const r = 26 + (SHOT ? 0 : Math.sin(now / 220) * 2.5);
  ctx.strokeStyle = colour; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.arc(tx + TILE / 2, ty + TILE / 2, r, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.moveTo(tx + TILE / 2 - 7, ty + 1); ctx.lineTo(tx + TILE / 2 + 7, ty + 1); ctx.lineTo(tx + TILE / 2, ty + 11); ctx.closePath(); ctx.fill();
}

function drawUnit(u, now) {
  const bob = SHOT ? 0 : Math.sin(now / 480 + u.id * 1.7) * 1.6;
  const lungeX = (u.lunge || 0) * (u.lungeDx || 0) * 13, lungeY = (u.lunge || 0) * (u.lungeDy || 0) * 9;
  const cx = BX + u.px * TILE + TILE / 2 + lungeX;
  const baseY = BY + u.py * TILE + TILE - 7 + lungeY;
  const cy = baseY - 26 + bob;
  const dim = u.acted && u !== active;
  ctx.save();
  if (dim) ctx.globalAlpha = 0.55;
  // faction ring + shadow
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(cx, baseY + 2, 19, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = u.side === 'player' ? '#57b6ff' : '#ff6a55'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, baseY + 2, 20, 7, 0, 0, Math.PI * 2); ctx.stroke();
  if (u === active) {
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
    const r = 24 + (SHOT ? 0 : Math.sin(now / 200) * 2);
    ctx.beginPath(); ctx.ellipse(cx, baseY + 2, r, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.moveTo(cx - 8, baseY - 62); ctx.lineTo(cx + 8, baseY - 62); ctx.lineTo(cx, baseY - 50); ctx.closePath(); ctx.fill();
  }
  const flash = u.flash > 0;
  const body = flash ? '#ffffff' : u.tint;
  // cloak / body
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(cx - 13, baseY); ctx.quadraticCurveTo(cx - 15, cy - 4, cx - 8, cy - 13);
  ctx.lineTo(cx + 8, cy - 13); ctx.quadraticCurveTo(cx + 15, cy - 4, cx + 13, baseY);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.moveTo(cx, cy - 13); ctx.lineTo(cx + 8, cy - 13);
  ctx.quadraticCurveTo(cx + 15, cy - 4, cx + 13, baseY); ctx.lineTo(cx, baseY); ctx.closePath(); ctx.fill();
  // belt + chest emblem
  ctx.fillStyle = '#3a2c22'; ctx.fillRect(cx - 11, cy + 6, 22, 4.5);
  ctx.fillStyle = u.side === 'player' ? '#ffd166' : '#2b2b33';
  ctx.beginPath(); ctx.arc(cx, cy - 3, 4.2, 0, Math.PI * 2); ctx.fill();
  // head
  ctx.fillStyle = flash ? '#fff' : '#eec39a';
  ctx.beginPath(); ctx.arc(cx, cy - 21, 8.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b2118';
  ctx.beginPath(); ctx.arc(cx - 3, cy - 21, 1.3, 0, Math.PI * 2); ctx.arc(cx + 3, cy - 21, 1.3, 0, Math.PI * 2); ctx.fill();
  // headgear + weapon by class
  ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  if (u.cls === 'knight' || u.cls === 'warlord') {
    ctx.fillStyle = u.cls === 'warlord' ? '#3d2430' : '#c8d2dc';
    ctx.beginPath(); ctx.arc(cx, cy - 23, 9.5, Math.PI, 0); ctx.fill();
    ctx.fillRect(cx - 9.5, cy - 24, 19, 3.5);
    if (u.cls === 'warlord') {   // horns
      ctx.strokeStyle = '#d8c9a8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx - 8, cy - 27); ctx.quadraticCurveTo(cx - 16, cy - 33, cx - 14, cy - 40); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 8, cy - 27); ctx.quadraticCurveTo(cx + 16, cy - 33, cx + 14, cy - 40); ctx.stroke();
    } else {                      // plume
      ctx.strokeStyle = '#e05252'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx, cy - 32); ctx.quadraticCurveTo(cx - 3, cy - 40, cx - 10, cy - 41); ctx.stroke();
    }
    // sword + shield
    ctx.strokeStyle = '#e8eef4'; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.moveTo(cx + 12, cy - 2); ctx.lineTo(cx + 22, cy - 20); ctx.stroke();
    ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx + 9, cy + 1); ctx.lineTo(cx + 14, cy - 5); ctx.stroke();
    ctx.fillStyle = u.cls === 'warlord' ? '#571f2b' : '#2f5f8f';
    ctx.beginPath(); ctx.moveTo(cx - 19, cy - 10); ctx.lineTo(cx - 8, cy - 10);
    ctx.lineTo(cx - 8, cy + 4); ctx.quadraticCurveTo(cx - 13.5, cy + 12, cx - 19, cy + 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(cx - 13.5, cy - 2, 3, 0, Math.PI * 2); ctx.fill();
  } else if (u.cls === 'spear' || u.cls === 'raider') {
    ctx.fillStyle = u.side === 'player' ? '#2e9e8f' : '#7a3a2a';
    ctx.beginPath(); ctx.arc(cx, cy - 24, 9, Math.PI, 0); ctx.fill();   // cap
    ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(cx + 14, cy + 12); ctx.lineTo(cx + 18, cy - 34); ctx.stroke();
    ctx.fillStyle = '#e8eef4';
    ctx.beginPath(); ctx.moveTo(cx + 18, cy - 44); ctx.lineTo(cx + 13.5, cy - 32); ctx.lineTo(cx + 22.5, cy - 32); ctx.closePath(); ctx.fill();
  } else if (u.cls === 'archer') {
    ctx.fillStyle = u.side === 'player' ? '#3c7a3a' : '#8a4a2e';
    ctx.beginPath(); ctx.moveTo(cx - 10, cy - 16); ctx.quadraticCurveTo(cx, cy - 38, cx + 10, cy - 16);
    ctx.quadraticCurveTo(cx, cy - 22, cx - 10, cy - 16); ctx.fill();    // hood
    ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(cx + 13, cy - 8, 15, -1.25, 1.25); ctx.stroke();  // bow
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(cx + 13 + 15 * Math.cos(-1.25), cy - 8 + 15 * Math.sin(-1.25));
    ctx.lineTo(cx + 13 + 15 * Math.cos(1.25), cy - 8 + 15 * Math.sin(1.25)); ctx.stroke();
    ctx.strokeStyle = '#e8eef4'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx + 4, cy - 8); ctx.lineTo(cx + 26, cy - 8); ctx.stroke();
  } else if (u.cls === 'mage' || u.cls === 'hexer') {
    ctx.fillStyle = u.cls === 'mage' ? '#5b3a8e' : '#46284a';
    ctx.beginPath(); ctx.moveTo(cx - 13, cy - 22); ctx.lineTo(cx + 3, cy - 46); ctx.lineTo(cx + 13, cy - 22); ctx.closePath(); ctx.fill();
    ctx.fillRect(cx - 14, cy - 24, 28, 4);                              // hat brim
    ctx.strokeStyle = '#6e4a2e'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(cx + 13, cy + 12); ctx.lineTo(cx + 17, cy - 26); ctx.stroke();
    ctx.fillStyle = u.cls === 'mage' ? '#ffb347' : '#c77dff';
    ctx.beginPath(); ctx.arc(cx + 17.5, cy - 31, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,160,0.55)';
    ctx.beginPath(); ctx.arc(cx + 17.5, cy - 31, 10, 0, Math.PI * 2); ctx.fill();
  } else if (u.cls === 'cleric') {
    ctx.fillStyle = '#f2e4c4';
    ctx.beginPath(); ctx.arc(cx, cy - 23, 9.5, Math.PI, 0); ctx.fill();
    ctx.fillRect(cx - 9.5, cy - 24, 19, 3);
    ctx.strokeStyle = '#b08a4a'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(cx + 13, cy + 12); ctx.lineTo(cx + 15, cy - 24); ctx.stroke();
    ctx.fillStyle = '#7be495';
    ctx.fillRect(cx + 11.5, cy - 36, 7, 18); ctx.fillRect(cx + 6, cy - 30.5, 18, 7);  // cross
  } else if (u.cls === 'brute') {
    ctx.fillStyle = '#5a4632';
    ctx.beginPath(); ctx.arc(cx, cy - 23, 10, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#6e4a2e'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(cx + 12, cy + 6); ctx.lineTo(cx + 20, cy - 22); ctx.stroke();
    ctx.fillStyle = '#7d7d88'; rr(cx + 12, cy - 36, 17, 15, 3); ctx.fill();          // maul head
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(cx + 12, cy - 29, 17, 3);
  }
  ctx.restore();
  // HP bar + name (never dimmed)
  const bw = 46, bx = cx - bw / 2, byy = baseY - 58 + bob;
  ctx.fillStyle = 'rgba(16,12,28,0.82)'; rr(bx - 2, byy - 2, bw + 4, 11, 4); ctx.fill();
  const frac = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = frac > 0.55 ? '#51d97a' : frac > 0.28 ? '#ffc94d' : '#ff5a4d';
  if (frac > 0) { rr(bx, byy, bw * frac, 7, 3); ctx.fill(); }
  text(u.hp + '', cx, byy + 3.5, 9.5, '#ffffff', 'center', 800);
  ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
  const nw = ctx.measureText(u.name).width + 10;
  ctx.fillStyle = u.side === 'player' ? 'rgba(24,58,96,0.88)' : 'rgba(96,30,24,0.88)';
  rr(cx - nw / 2, baseY + 9, nw, 15, 7); ctx.fill();
  text(u.name, cx, baseY + 16.5, 11, '#ffffff', 'center', 700);
}

// ---------- chrome: header, turn ribbon, panel, footer ----------
function drawHeader() {
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#2b1b47'); g.addColorStop(0.55, '#4a2b57'); g.addColorStop(1, '#7a3b4f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 64);
  // dusk sun + fort silhouette
  ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(1188, 40, 21, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,179,71,0.30)'; ctx.beginPath(); ctx.arc(1188, 40, 31, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1d1233';
  ctx.fillRect(1108, 34, 52, 30); ctx.fillRect(1108, 26, 10, 10); ctx.fillRect(1129, 26, 10, 10); ctx.fillRect(1150, 26, 10, 10);
  text('SENJA TACTICS', 24, 26, 27, '#ffe9c4', 'left', 900);
  text('Hold the Last Fort — defeat the enemy force & Warlord Kargath', 25, 50, 14.5, '#e8d5ff', 'left', 600);
  const heroes = alive('player').length, foes = alive('enemy').length;
  text('ROUND ' + round, 742, 24, 19, '#ffffff', 'center', 900);
  text('Heroes ' + heroes + '/5   ·   Enemies ' + foes + '/7', 742, 48, 14, '#ffe9c4', 'center', 700);
  const phaseLabel = winner ? (winner === 'player' ? '★ VICTORY' : 'DEFEAT')
    : !active ? '' : active.side === 'player'
      ? (phase === 'move' ? 'YOUR MOVE — ' + active.name : 'YOUR ATTACK — ' + active.name)
      : 'ENEMY TURN — ' + active.name;
  ctx.fillStyle = winner === 'player' ? '#2e7d46' : active && active.side === 'enemy' ? '#8e3324' : '#2456a6';
  rr(872, 13, 212, 38, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.5; rr(872, 13, 212, 38, 9); ctx.stroke();
  text(phaseLabel, 978, 32, 15.5, '#ffffff', 'center', 900);
}

function drawRibbon() {
  ctx.fillStyle = '#1d1233'; ctx.fillRect(0, 64, W, 46);
  text('TURN ORDER', 24, 87, 13, '#b9a8e8', 'left', 900);
  text('SPD →', 24, 101, 10.5, '#7d6fa8', 'left', 700);
  const order = queue.filter(u => u.alive);
  const startX = 118, slotW = Math.min(92, (W - startX - 16) / Math.max(1, order.length));
  order.forEach((u, i) => {
    const x = startX + i * slotW, isActive = u === active;
    ctx.fillStyle = isActive ? '#ffd166' : u.acted ? '#32254f' : u.side === 'player' ? '#2456a6' : '#8e3324';
    rr(x + 2, 69, slotW - 5, 36, 8); ctx.fill();
    if (isActive) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; rr(x + 2, 69, slotW - 5, 36, 8); ctx.stroke(); }
    ctx.fillStyle = u.tint; ctx.beginPath(); ctx.arc(x + 15, 87, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#eec39a'; ctx.beginPath(); ctx.arc(x + 15, 84, 5, 0, Math.PI * 2); ctx.fill();
    const fg = isActive ? '#3a2c10' : u.acted ? '#8d7fb8' : '#ffffff';
    text(u.name, x + 27, 80, 13, fg, 'left', 800);
    text((u.label === 'Spearman' ? 'Spear' : u.label) + ' · ' + u.spd, x + 27, 96, 10.5, fg, 'left', 600);
    if (u.acted && !isActive) text('✓', x + slotW - 13, 80, 13, '#7be495', 'center', 900);
  });
}

function statChip(x, y, label, value, colour) {
  ctx.fillStyle = 'rgba(255,255,255,0.07)'; rr(x, y, 98, 44, 8); ctx.fill();
  text(label, x + 49, y + 13, 11, '#b9a8e8', 'center', 800);
  text(value, x + 49, y + 32, 18, colour || '#ffffff', 'center', 900);
}

function drawPanel(now) {
  const x = PX, y = BY, w = PW, h = ROWS * TILE;
  ctx.fillStyle = '#221741'; rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = '#4a3577'; ctx.lineWidth = 2; rr(x, y, w, h, 14); ctx.stroke();
  const focus = (hover && unitAt(hover.x, hover.y)) || active || alive('player')[0] || null;
  let cy = y + 16;
  if (focus) {
    ctx.fillStyle = focus.side === 'player' ? '#2456a6' : '#8e3324';
    rr(x + 14, cy, w - 28, 62, 10); ctx.fill();
    ctx.fillStyle = focus.tint; ctx.beginPath(); ctx.arc(x + 48, cy + 31, 21, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#eec39a'; ctx.beginPath(); ctx.arc(x + 48, cy + 25, 11, 0, Math.PI * 2); ctx.fill();
    text(focus.name + ' — ' + focus.label, x + 80, cy + 21, 21, '#ffffff', 'left', 900);
    text((focus.side === 'player' ? 'Your hero' : 'Enemy') + ' · ' + focus.weapon +
      (focus.healer ? ' · heals allies 10 HP' : focus.cls === 'mage' ? ' · splash 3 to neighbours' : ''),
      x + 80, cy + 44, 13.5, '#ffe9c4', 'left', 600);
    // HP bar
    const bx = x + 14, bw = w - 28;
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; rr(bx, cy + 70, bw, 18, 6); ctx.fill();
    const frac = Math.max(0, focus.hp / focus.maxHp);
    ctx.fillStyle = frac > 0.55 ? '#51d97a' : frac > 0.28 ? '#ffc94d' : '#ff5a4d';
    if (frac > 0) { rr(bx, cy + 70, bw * frac, 18, 6); ctx.fill(); }
    text('HP ' + focus.hp + ' / ' + focus.maxHp, x + w / 2, cy + 79, 13, '#ffffff', 'center', 900);
    cy += 98;
    const chips = [['MOV', focus.mov], ['RANGE', focus.rng[0] === focus.rng[1] ? focus.rng[0] : focus.rng[0] + '–' + focus.rng[1]],
      ['ATK', focus.atk], ['DEF', focus.def]];
    chips.forEach((c, i) => statChip(x + 14 + i * 108, cy, c[0], '' + c[1], i === 0 ? '#8fd0ff' : i === 1 ? '#ff9a8a' : '#ffffff'));
    cy += 54;
    text('SPD ' + focus.spd + ' (turn order)   ·   Terrain: ' + terrainAt(focus.x, focus.y).name +
      (terrainAt(focus.x, focus.y).def ? '  DEF +' + terrainAt(focus.x, focus.y).def : '') +
      (terrainAt(focus.x, focus.y).heal ? '  heals ' + terrainAt(focus.x, focus.y).heal + '/turn' : ''),
      x + 16, cy + 8, 13.5, '#cfc2f2', 'left', 700);
    cy += 26;
  }
  // forecast / objective box
  ctx.fillStyle = 'rgba(255,209,102,0.10)'; rr(x + 14, cy, w - 28, 96, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,209,102,0.55)'; ctx.lineWidth = 1.5; rr(x + 14, cy, w - 28, 96, 10); ctx.stroke();
  const hoverUnit = hover ? unitAt(hover.x, hover.y) : null;
  const from = phase === 'move' && hover && reachable.has(key(hover.x, hover.y)) ? hover : active;
  const forecastTarget = (hoverUnit && hoverUnit.side === 'enemy') ? hoverUnit
    : (active && active.side === 'player' && from ? targetsFrom(active, from)[0] : null);
  if (active && active.side === 'player' && forecastTarget && from &&
      dist(from, forecastTarget) >= active.rng[0] && dist(from, forecastTarget) <= active.rng[1]) {
    const hoverUnit = forecastTarget;
    const f = forecast(active, hoverUnit, from);
    text('⚔  ' + active.name + ' → ' + hoverUnit.name + '   forecast', x + 28, cy + 20, 16, '#ffd166', 'left', 900);
    text('Damage ' + f.dmg + (f.kills ? '  —  LETHAL!' : '') + '      Hit ' + f.hit + '%      Crit 10% ×1.5',
      x + 28, cy + 46, 15, '#ffffff', 'left', 700);
    text(f.canCounter && !f.kills
      ? 'Counter: ' + f.counterDmg + ' dmg back' + (f.diesToCounter ? '  —  YOU WOULD FALL!' : '')
      : 'No counterattack possible', x + 28, cy + 72, 15, f.diesToCounter && !f.kills ? '#ff8a70' : '#b9f0c8', 'left', 700);
  } else if (active && active.side === 'player' && phase === 'move') {
    text('▶  ' + active.name + "'s turn — move " + active.mov + ', range ' +
      (active.rng[0] === active.rng[1] ? active.rng[0] : active.rng[0] + '–' + active.rng[1]), x + 28, cy + 20, 16, '#8fd0ff', 'left', 900);
    text('Blue tiles = movement. Hover one to preview', x + 28, cy + 46, 14.5, '#ffffff', 'left', 600);
    text('the red attack range from there, then click.', x + 28, cy + 68, 14.5, '#ffffff', 'left', 600);
  } else if (active && active.side === 'player') {
    text('⚔  ' + active.name + ' — choose a target', x + 28, cy + 20, 16, '#ff9a8a', 'left', 900);
    text('Red-ringed enemies can be attacked now.', x + 28, cy + 46, 14.5, '#ffffff', 'left', 600);
    text(active.healer ? 'Green-ringed allies can be healed.' : 'Or WAIT to hold this ground.', x + 28, cy + 68, 14.5, '#ffffff', 'left', 600);
  } else if (active) {
    text('☠  Enemy turn — ' + active.name + ' the ' + active.label, x + 28, cy + 20, 16, '#ff9a8a', 'left', 900);
    text('Red tiles = where ' + active.name + ' can move.', x + 28, cy + 46, 14.5, '#ffffff', 'left', 600);
    text('Forest +2 DEF · Hill +1 DEF, +1 ATK · Fort heals.', x + 28, cy + 68, 14.5, '#ffffff', 'left', 600);
  } else {
    text('★  Objective', x + 28, cy + 20, 16, '#ffd166', 'left', 900);
    text('Defeat all 7 enemies, Warlord included.', x + 28, cy + 46, 14.5, '#ffffff', 'left', 600);
    text('Lose if all 5 heroes fall. Press R to restart.', x + 28, cy + 68, 14.5, '#ffffff', 'left', 600);
  }
  cy += 110;
  // buttons
  buttons = [];
  const defs = [
    { id: 'wait', label: 'WAIT  (Space)', colour: '#2456a6', enabled: active && active.side === 'player' && (phase === 'move' || phase === 'action') },
    { id: 'undo', label: 'UNDO MOVE  (U)', colour: '#4a3577', enabled: active && active.side === 'player' && phase === 'action' && !!preMove },
    { id: 'help', label: 'HELP  (H)', colour: '#4a3577', enabled: true },
    { id: 'restart', label: 'RESTART  (R)', colour: '#7a3b4f', enabled: true },
  ];
  defs.forEach((d, i) => {
    const bx = x + 14 + (i % 2) * 222, by = cy + Math.floor(i / 2) * 52;
    buttons.push({ ...d, x: bx, y: by, w: 214, h: 44 });
    ctx.globalAlpha = d.enabled ? 1 : 0.38;
    ctx.fillStyle = d.colour; rr(bx, by, 214, 44, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.5; rr(bx, by, 214, 44, 9); ctx.stroke();
    text(d.label, bx + 107, by + 22, 15, '#ffffff', 'center', 900);
    ctx.globalAlpha = 1;
  });
  cy += 112;
  // legend
  text('TERRAIN', x + 16, cy + 6, 12, '#b9a8e8', 'left', 900);
  const legend = [['#2f6b3a', 'Forest DEF+2'], ['#9a8a68', 'Hill DEF+1 ATK+1'], ['#2e6f9e', 'River blocked'],
    ['#a8a29a', 'Fort DEF+3 heal'], ['#d9c8a8', 'Village heal'], ['#c2a06b', 'Bridge / road']];
  legend.forEach((l, i) => {
    const lx = x + 16 + (i % 2) * 222, ly = cy + 24 + Math.floor(i / 2) * 24;
    ctx.fillStyle = l[0]; rr(lx, ly - 8, 16, 16, 4); ctx.fill();
    text(l[1], lx + 23, ly, 13, '#e8e0ff', 'left', 600);
  });
}

function drawFooter() {
  const y = BY + ROWS * TILE + 14;
  ctx.fillStyle = '#1d1233'; rr(BX, y, COLS * TILE, 82, 12); ctx.fill();
  ctx.strokeStyle = '#4a3577'; ctx.lineWidth = 1.5; rr(BX, y, COLS * TILE, 82, 12); ctx.stroke();
  text('BATTLE LOG', BX + 16, y + 17, 12, '#b9a8e8', 'left', 900);
  log.slice(0, 3).forEach((line, i) => {
    text((i === 0 ? '▸ ' : '· ') + line, BX + 16, y + 38 + i * 17, 14,
      i === 0 ? '#ffffff' : '#a99ad0', 'left', i === 0 ? 700 : 600);
  });
  text('Click / arrows+Enter · Space wait · U undo · H help · M sound ' + (muted ? 'off' : 'on'),
    PX + 14, y + 24, 13.5, '#a99ad0', 'left', 600);
  text('Blue = move range · Red = attack range · Ring = target', PX + 14, y + 47, 13.5, '#a99ad0', 'left', 600);
  text('Archers shoot 2–3 · Mage splashes · Cleric heals 10', PX + 14, y + 70, 13.5, '#a99ad0', 'left', 600);
}

function drawBanner(now) {
  if (!banner) return;
  const t = banner.hold || SHOT ? 1 : Math.min(1, banner.t / 0.35);
  const fade = banner.hold || SHOT ? 1 : banner.t > 1.7 ? Math.max(0, 1 - (banner.t - 1.7) / 0.5) : 1;
  if (fade <= 0) { banner = null; return; }
  ctx.save(); ctx.globalAlpha = fade;
  const bw = 560, bh = banner.hold ? 168 : 118, bx = BX + COLS * TILE / 2 - bw / 2, by = 330;
  ctx.fillStyle = 'rgba(20,12,38,0.92)'; rr(bx, by, bw, bh, 18); ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; rr(bx, by, bw, bh, 18); ctx.stroke();
  text(banner.text, BX + COLS * TILE / 2, by + 46, banner.hold ? 52 : 42, '#ffd166', 'center', 900);
  text(banner.sub, BX + COLS * TILE / 2, by + (banner.hold ? 92 : 84), 17, '#ffffff', 'center', 700);
  if (banner.hold && winner === 'player') {
    text('Won in ' + round + ' rounds · ' + alive('player').length + '/5 heroes standing · ' + kos + ' KOs by your squad',
      BX + COLS * TILE / 2, by + 126, 16, '#b9f0c8', 'center', 800);
    text('Press R to play again — try ?seed=7 for a new battle', BX + COLS * TILE / 2, by + 150, 14, '#cfc2f2', 'center', 600);
  }
  ctx.restore();
}

function drawHelp() {
  if (!helpOpen) return;
  ctx.fillStyle = 'rgba(12,8,26,0.88)'; ctx.fillRect(0, 0, W, H);
  const x = 290, y = 96, w = 700, h = 608;
  ctx.fillStyle = '#221741'; rr(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.5; rr(x, y, w, h, 18); ctx.stroke();
  text('HOW TO PLAY — SENJA TACTICS', x + w / 2, y + 42, 26, '#ffd166', 'center', 900);
  const lines = [
    ['Goal', 'Defeat all 7 enemies (Warlord Kargath included).'],
    ['', 'You lose if all 5 heroes fall. The map always ends.'],
    ['Turn order', 'Units act one by one in SPD order — see the ribbon.'],
    ['Move', 'Click a blue tile (MOV budget; forest/hill cost 2,'],
    ['', 'river is blocked, enemies block, allies can be passed).'],
    ['Attack', 'Hover a destination to preview its red attack range,'],
    ['', 'then click a red-ringed enemy. Forecast shows damage,'],
    ['', 'hit % and the counterattack you would take.'],
    ['Classes', 'Knight tank · Spearman fast · Archer range 2–3 (never'],
    ['', 'adjacent) · Mage range 1–2 + splash · Cleric heals 10.'],
    ['Terrain', 'Forest DEF+2 · Hill DEF+1 & ATK+1 · Fort DEF+3 and'],
    ['', 'heals 4 · Village heals 3 · Bridge crosses the river.'],
    ['Keys', 'Arrows + Enter · Space wait · U undo move · R restart'],
    ['', 'H help · M sound.  Seeded battles: ?seed=42'],
  ];
  lines.forEach((l, i) => {
    if (l[0]) text(l[0], x + 44, y + 92 + i * 33, 16, '#8fd0ff', 'left', 900);
    text(l[1], x + 190, y + 92 + i * 33, 16, '#ffffff', 'left', 600);
  });
  text('Click anywhere or press H to close', x + w / 2, y + h - 30, 14.5, '#b9a8e8', 'center', 700);
}

// ---------- input ----------
function canvasPos(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) * W / r.width, y: (ev.clientY - r.top) * H / r.height };
}
function tileFromPos(p) {
  const x = Math.floor((p.x - BX) / TILE), y = Math.floor((p.y - BY) / TILE);
  return inBoard(x, y) ? { x, y } : null;
}
canvas.addEventListener('mousemove', (ev) => {
  const t = tileFromPos(canvasPos(ev));
  if (t) { hover = t; cursor = t; }
});
canvas.addEventListener('click', (ev) => {
  audio();
  const p = canvasPos(ev);
  if (helpOpen) { helpOpen = false; return; }
  for (const b of buttons) {
    if (b.enabled && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      pressButton(b.id); return;
    }
  }
  const t = tileFromPos(p);
  if (t) clickTile(t.x, t.y);
});
function pressButton(id) {
  if (id === 'help') helpOpen = !helpOpen;
  else if (id === 'restart') restart();
  else if (id === 'wait' && active && active.side === 'player' && (phase === 'move' || phase === 'action')) {
    say(active.name + ' waits and holds position.');
    phase = 'anim'; endActivation();
  } else if (id === 'undo' && active && phase === 'action' && preMove) {
    active.x = preMove.x; active.y = preMove.y; cursor = { ...preMove }; preMove = null;
    reachable = computeReachable(active); phase = 'move';
    say(active.name + ' steps back — choose another move.');
    sfx.select();
  }
}
function clickTile(x, y) {
  cursor = { x, y }; hover = { x, y };
  if (!active || active.side !== 'player' || winner) return;
  const occ = unitAt(x, y);
  if (phase === 'move') {
    if (occ && occ.side === 'enemy' && dist(active, occ) >= active.rng[0] && dist(active, occ) <= active.rng[1]) {
      doAttack(active, occ); return;                       // attack without moving
    }
    if (reachable.has(key(x, y))) { doMove(active, x, y); return; }
    if (occ) say(occ.name + ' the ' + occ.label + ' — HP ' + occ.hp + '/' + occ.maxHp +
      ', MOV ' + occ.mov + ', range ' + occ.rng[0] + '–' + occ.rng[1] + '.');
    else say(terrainAt(x, y).name + ' — move cost ' + (terrainAt(x, y).cost > 90 ? 'blocked' : terrainAt(x, y).cost) +
      (terrainAt(x, y).def ? ', DEF +' + terrainAt(x, y).def : '') + '. Blue tiles are reachable.');
  } else if (phase === 'action') {
    if (occ && occ.side === 'enemy' && dist(active, occ) >= active.rng[0] && dist(active, occ) <= active.rng[1]) {
      doAttack(active, occ);
    } else if (occ && occ.side === 'player' && healTargetsFrom(active, active).includes(occ)) {
      doHeal(active, occ);
    } else {
      say('No target there — click a red-ringed enemy' + (active.healer ? ' or green-ringed ally' : '') + ', or WAIT.');
    }
  }
}
window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (k === 'h') { helpOpen = !helpOpen; return; }
  if (k === 'm') { muted = !muted; say('Sound ' + (muted ? 'off' : 'on') + '.'); return; }
  if (k === 'r') { restart(); return; }
  if (helpOpen) return;
  if (k === ' ' || k === 'w') { ev.preventDefault(); pressButton('wait'); }
  else if (k === 'u') pressButton('undo');
  else if (k === 'enter') { audio(); clickTile(cursor.x, cursor.y); }
  else if (k.startsWith('arrow')) {
    ev.preventDefault();
    const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    cursor = { x: Math.max(0, Math.min(COLS - 1, cursor.x + d[0])),
               y: Math.max(0, Math.min(ROWS - 1, cursor.y + d[1])) };
    hover = { ...cursor };
  }
});

// ---------- setup & screenshot staging ----------
function restart() {
  seed = (parseInt(params.get('seed') || '20261213', 10) >>> 0) || 1;
  winner = null; round = 1; kos = 0; log = []; floaters = []; particles = []; slashes = [];
  banner = null; helpOpen = false; hover = null; startedAt = performance.now();
  freshSquad();
  say('Dusk falls on the last fort. Your five heroes hold the west bank.');
  startRound();
}
function stageShot(name) {
  // Real game states, arranged mid-battle so each screenshot shows the systems.
  restart();
  const put = (n, x, y, hp) => { const u = byName(n); u.x = x; u.y = y; u.px = x; u.py = y; if (hp) u.hp = hp; return u; };
  if (name === 'cover') {
    round = 3; kos = 1;
    put('Bara', 4, 4, 24); put('Sena', 2, 4, 19); put('Lila', 3, 2, 20);
    put('Nara', 3, 6, 15); put('Tia', 1, 5, 21);
    put('Rook', 6, 3, 13); put('Vex', 7, 6, 24); put('Ghor', 7, 4, 29);
    put('Mira', 9, 1, 20); put('Sable', 9, 7, 19); put('Dain', 8, 6, 18); put('Kargath', 10, 4, 40);
    buildQueue();
    for (const n of ['Mira']) byName(n).acted = true;
    active = byName('Lila'); phase = 'move';
    reachable = computeReachable(active);
    hover = { x: 4, y: 2 }; cursor = { x: 4, y: 2 };   // preview: Rook in bow range from the hill path
    banner = null;
    log = ['Lila the Archer — blue = move range, red = bow range 2–3 from the hovered tile.',
      'Bara holds the bridge against Ghor the Brute (29/36 HP).',
      'Round 3 — 5 heroes vs 7 enemies. Defeat Warlord Kargath!'];
  } else if (name === 'attack') {
    round = 4; kos = 2;
    put('Bara', 6, 4, 21); put('Sena', 4, 3, 14); put('Lila', 4, 2, 17);
    put('Nara', 4, 6, 12); put('Tia', 4, 5, 18);
    put('Rook', 7, 2, 8); put('Vex', 8, 5, 16); put('Ghor', 7, 4, 17);
    put('Mira', 9, 1, 20); put('Sable', 9, 7, 11); put('Dain', 8, 7, 18); put('Kargath', 10, 4, 40);
    buildQueue();
    active = byName('Bara'); phase = 'action';
    reachable = computeReachable(active);
    hover = { x: 7, y: 4 }; cursor = { x: 7, y: 4 };
    banner = null;
    const bara = byName('Bara'), ghor = byName('Ghor');
    bara.lunge = 0.9; bara.lungeDx = 1; bara.lungeDy = 0; ghor.flash = 1;
    slashes.push({ x: BX + 7 * TILE + TILE / 2, y: BY + 4 * TILE + TILE / 2, colour: '#ffd166', t: 0.1, hold: true });
    floaters.push({ x: BX + 7 * TILE + TILE / 2, y: BY + 4 * TILE - 8, text: '-7', colour: '#ff8a70', big: true, t: 0, hold: true });
    burst(ghor, '#ffb27a', 16);
    log = ['Bara hits Ghor for 7 — 17/36 HP left. Forecast: counter 8 dmg back.',
      'Sena speared Rook down to 8 HP on the north bank.',
      'Round 4 — hold the bridge, break the Warlord’s guard.'];
  } else if (name === 'enemy') {
    round = 5; kos = 3;
    put('Bara', 6, 4, 13); put('Sena', 6, 2, 9); put('Lila', 4, 2, 17);
    put('Nara', 4, 6, 12); put('Tia', 4, 5, 18);
    put('Rook', 7, 2, 0); put('Vex', 7, 6, 16); put('Ghor', 7, 4, 8);
    put('Mira', 8, 1, 20); put('Sable', 8, 7, 11); put('Dain', 8, 6, 18); put('Kargath', 9, 4, 33);
    byName('Rook').alive = false;
    buildQueue();
    for (const n of ['Lila', 'Sena', 'Tia']) byName(n).acted = true;
    active = byName('Kargath'); phase = 'enemy';
    reachable = computeReachable(active);
    hover = { x: 6, y: 4 }; cursor = { x: 6, y: 4 };
    banner = null;
    log = ['Enemy turn — Warlord Kargath advances! Red tiles = his move range.',
      'Tia mended Sena for 10 HP. Ghor is down to 8 HP.',
      'Round 5 — 5 heroes vs 6 enemies. The fort still holds.'];
  } else if (name === 'victory') {
    round = 8; kos = 7;
    put('Bara', 9, 7, 11); put('Sena', 8, 7, 7); put('Lila', 7, 1, 14);
    put('Nara', 8, 1, 9); put('Tia', 10, 7, 16);
    for (const n of ['Rook', 'Vex', 'Ghor', 'Mira', 'Sable', 'Dain', 'Kargath']) {
      const u = byName(n); u.alive = false; u.hp = 0;
    }
    buildQueue(); active = null; phase = 'over'; winner = 'player';
    hover = null; cursor = { x: 9, y: 7 };
    banner = { text: 'VICTORY!', sub: 'The fort holds — the enemy force is broken', t: 0, hold: true };
    log = ['Victory in 8 rounds! Warlord Kargath has fallen.',
      'All five heroes still stand as the sun sets.',
      'Press R to play again — try ?seed=7 for a new battle.'];
  }
}

// ---------- main loop ----------
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  for (const u of units) {
    u.px += (u.x - u.px) * Math.min(1, dt * 9);
    u.py += (u.y - u.py) * Math.min(1, dt * 9);
    if (u.lunge > 0 && !SHOT) u.lunge = Math.max(0, u.lunge - dt * 3.2);
    if (u.flash > 0 && !SHOT) u.flash = Math.max(0, u.flash - dt * 2.6);
  }
  if (banner && !banner.hold && !SHOT) banner.t += dt;
  floaters = floaters.filter(f => f.hold || (f.t += dt) < 1.25);
  particles = particles.filter(p => {
    if (p.hold) return true;
    p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt;
    return p.t < p.life;
  });
  slashes = slashes.filter(s => s.hold || (s.t += dt) < 0.32);

  ctx.fillStyle = '#171126'; ctx.fillRect(0, 0, W, H);
  drawHeader();
  drawRibbon();
  drawTerrain(now);
  drawHighlights(now);
  // dead units: a small fallen marker
  for (const u of units) if (!u.alive) {
    const [tx, ty] = tileXY(u.x, u.y);
    ctx.strokeStyle = 'rgba(40,30,50,0.65)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx + 20, ty + 20); ctx.lineTo(tx + 42, ty + 42);
    ctx.moveTo(tx + 42, ty + 20); ctx.lineTo(tx + 20, ty + 42); ctx.stroke();
  }
  for (const u of alive().slice().sort((a, b) => a.py - b.py)) drawUnit(u, now);
  for (const s of slashes) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(-0.7);
    ctx.strokeStyle = s.colour; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 30, -0.9, 0.9); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 30, -0.9, 0.9); ctx.stroke();
    ctx.restore();
  }
  for (const p of particles) {
    ctx.globalAlpha = p.hold ? 0.95 : Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.colour; ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) {
    const rise = f.hold ? 0 : f.t * 34;
    ctx.font = '900 ' + (f.big ? 26 : 17) + 'px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(20,12,38,0.9)';
    ctx.strokeText(f.text, f.x, f.y - rise);
    ctx.fillStyle = f.colour; ctx.fillText(f.text, f.x, f.y - rise);
  }
  drawPanel(now);
  drawFooter();
  drawBanner(now);
  drawHelp();
  requestAnimationFrame(frame);
}

if (SHOT) stageShot(SHOT); else restart();
requestAnimationFrame(frame);
