// Emberfall Tactics — static data: terrain, classes, heroes, maps.
// Everything here is original; all art is drawn procedurally at runtime.
"use strict";

const TILE = 72, COLS = 12, ROWS = 9;

// Terrain table. `cost` is movement points to enter; Infinity = impassable.
// def = flat damage soaked, avoid = % subtracted from attacker's hit chance.
const TERRAIN = {
  ".": { name: "Meadow", cost: 1, def: 0, avoid: 0,  base: "#5d7a3a", lite: "#6d8a46", dark: "#4c6530" },
  "F": { name: "Emberwood", cost: 2, def: 2, avoid: 15, base: "#38784a", lite: "#386e3d", dark: "#22482a" },
  "H": { name: "High Hill", cost: 2, def: 1, avoid: 5,  base: "#8a7a52", lite: "#9c8a60", dark: "#726444" },
  "W": { name: "River", cost: Infinity, def: 0, avoid: 0, base: "#35689c", lite: "#35709f", dark: "#214a6e" },
  "R": { name: "Old Ruins", cost: 1, def: 3, avoid: 10, base: "#7d7468", lite: "#8f8678", dark: "#655d52" },
  "A": { name: "Ashfield", cost: 1, def: 0, avoid: 0,  base: "#4c4457", lite: "#584e66", dark: "#3d3748" },
};

// Class table. range = [min, max] in Manhattan tiles. ability = ember-ability.
const CLASSES = {
  knight: { label: "Knight",  hp: 38, move: 4, atk: 12, def: 4, spd: 5, range: [1, 1], hit: 90, crit: 5,
            color: "#e8b34b", cloak: "#b04040", skin: "#e8b98a", hair: "#4a3220", weapon: "sword",
            ability: { name: "Shield Slam", cd: 3, desc: "Heavy blow: +6 dmg and stuns the foe for a turn." } },
  archer: { label: "Archer",  hp: 26, move: 5, atk: 10, def: 2, spd: 8, range: [2, 3], hit: 88, crit: 12,
            color: "#6fce7e", cloak: "#38784a", skin: "#c98d5f", hair: "#1e1a16", weapon: "bow",
            ability: { name: "Piercing Volley", cd: 3, desc: "Loose at range +2, ignoring terrain defence." } },
  mage:   { label: "Pyromancer", hp: 24, move: 4, atk: 12, def: 1, spd: 6, range: [1, 2], hit: 86, crit: 8,
            color: "#ff8a4d", cloak: "#7d3d99", skin: "#f0c8a0", hair: "#b33a2b", weapon: "staff",
            ability: { name: "Ember Nova", cd: 4, desc: "Blast a 3×3 area for 9 fire damage." } },
  cleric: { label: "Cleric",  hp: 28, move: 4, atk: 8,  def: 2, spd: 6, range: [1, 2], hit: 88, crit: 4,
            color: "#f3e9d2", cloak: "#35689c", skin: "#8a5a3b", hair: "#e8e2d2", weapon: "mace",
            ability: { name: "Kindled Mend", cd: 3, desc: "Restore 16 HP to an ally within 3 tiles." } },
  rogue:  { label: "Rogue",   hp: 27, move: 6, atk: 11, def: 2, spd: 10, range: [1, 1], hit: 92, crit: 22,
            color: "#b48ce8", cloak: "#453a68", skin: "#d9a06b", hair: "#453a68", weapon: "dagger",
            ability: { name: "Shadowstep", cd: 3, desc: "Blink up to 4 tiles, then strike with +30% crit." } },
  raider: { label: "Ash Raider", hp: 25, move: 5, atk: 8,  def: 2, spd: 7, range: [1, 1], hit: 86, crit: 8,
            color: "#e0524d", cloak: "#7a3d3d", skin: "#b98a68", hair: "#14101d", weapon: "axe" },
  husk:   { label: "Husk Archer", hp: 20, move: 4, atk: 8,  def: 1, spd: 7, range: [2, 3], hit: 84, crit: 8,
            color: "#c9c2a8", cloak: "#5d5844", skin: "#cfc7ae", hair: "#5d5844", weapon: "bow" },
  pyro:   { label: "Ash Pyro", hp: 20, move: 4, atk: 10, def: 1, spd: 6, range: [1, 2], hit: 84, crit: 6,
            color: "#ff6a3d", cloak: "#96422a", skin: "#a87a5a", hair: "#ff8a4d", weapon: "staff" },
  brute:  { label: "Cinder Brute", hp: 36, move: 3, atk: 12, def: 4, spd: 3, range: [1, 1], hit: 82, crit: 6,
            color: "#9a5a3d", cloak: "#5d4230", skin: "#8a6248", hair: "#14101d", weapon: "club" },
  warlord:{ label: "Ash Warlord", hp: 44, move: 4, atk: 13, def: 4, spd: 6, range: [1, 1], hit: 88, crit: 12,
            color: "#ffd24d", cloak: "#33284a", skin: "#c98d5f", hair: "#e8e2d2", weapon: "greatsword" },
};

const HEROES = [
  { name: "Kael", cls: "knight" },
  { name: "Lyra", cls: "archer" },
  { name: "Mira", cls: "mage" },
  { name: "Sana", cls: "cleric" },
  { name: "Vex",  cls: "rogue" },
];

// Three sequential battles. `grid` rows are COLS wide; spawns are [x, y].
const MAPS = [
  {
    name: "The Burned Ford",
    objective: "Rout the raiders holding the river ford.",
    grid: [
      "....FF......",
      "..F....H..F.",
      ".....WW.....",
      ".R...WW..H..",
      ".....RR.....",
      "..H..WW...R.",
      ".....WW..F..",
      ".F...WW.....",
      "....FF...H..",
    ],
    heroes: [[1, 4], [0, 2], [0, 6], [1, 7], [2, 3]],
    enemies: [
      { name: "Raider", cls: "raider", at: [7, 4] },
      { name: "Raider", cls: "raider", at: [8, 2] },
      { name: "Husk", cls: "husk", at: [9, 5] },
      { name: "Pyro", cls: "pyro", at: [8, 7] },
      { name: "Raider", cls: "raider", at: [10, 3] },
    ],
  },
  {
    name: "Emberwood Ambush",
    objective: "Break the ambush in the emberwood — mind the brute.",
    grid: [
      "FF....FF..H.",
      "F..R....F...",
      "..FF..AA..F.",
      ".H..AAAA....",
      "....A..A.R..",
      "..F.AAAA..H.",
      ".F...AA...F.",
      "...R....FF..",
      "H..FF....F..",
    ],
    heroes: [[1, 4], [0, 3], [0, 5], [1, 6], [2, 4]],
    enemies: [
      { name: "Raider", cls: "raider", at: [6, 3] },
      { name: "Raider", cls: "raider", at: [6, 5] },
      { name: "Husk", cls: "husk", at: [8, 2] },
      { name: "Pyro", cls: "pyro", at: [7, 4] },
      { name: "Brute", cls: "brute", at: [9, 4] },
      { name: "Husk", cls: "husk", at: [10, 6] },
    ],
  },
  {
    name: "Throne of Ash",
    objective: "Slay Warlord Cindervane and end the burning.",
    grid: [
      "A...RR...A..",
      ".A..R..R..H.",
      "..A......A..",
      "H..AAAAAA...",
      "....A..A..R.",
      ".R..AAAA....",
      "...A....A.H.",
      ".H..R..R....",
      "A...RR...A..",
    ],
    heroes: [[1, 4], [0, 2], [0, 6], [1, 7], [2, 3]],
    enemies: [
      { name: "Raider", cls: "raider", at: [7, 2] },
      { name: "Pyro", cls: "pyro", at: [8, 4] },
      { name: "Husk", cls: "husk", at: [9, 1] },
      { name: "Brute", cls: "brute", at: [8, 6] },
      { name: "Cindervane", cls: "warlord", at: [10, 4] },
    ],
  },
];

const DIFFICULTY = {
  story:    { label: "Story",    enemyHp: 0.8,  enemyAtk: -2, score: 1 },
  standard: { label: "Standard", enemyHp: 0.95,  enemyAtk: 0,  score: 2 },
  hard:     { label: "Hard",     enemyHp: 1.25, enemyAtk: 2,  score: 3 },
};
