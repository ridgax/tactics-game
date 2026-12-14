# tactics-game

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ridgax/tactics-game/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ridgax/tactics-game/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Emberfall Tactics** — a complete turn-based tactics campaign that plays offline in a desktop browser. Lead five heroes — Kael the Knight, Lyra the Archer, Mira the Pyromancer, Sana the Cleric and Vex the Rogue — through three battles against the Ashen Court: the Burned Ford, an Emberwood ambush, and Warlord Cindervane on the Throne of Ash. A 12×9 grid with real terrain (emberwood cover, hills that extend ranged weapons, an impassable river, defensive ruins, scorched ashfields), Dijkstra movement ranges with path preview, a combat forecast showing damage / hit / crit / counterattack before you commit, flanking bonuses, counterattacks, and one ember-ability per hero on cooldown — Shield Slam stun, Piercing Volley, a 3×3 Ember Nova, Kindled Mend, and a crit-charged Shadowstep. Enemies run a scoring AI that weighs expected damage, kills, wounded targets, your healer, and cover. Win a battle and choose how the squad grows (heal, +max HP, or +attack); lose and retry the battle. Three difficulties, initiative queue, battle log, synthesized WebAudio SFX, particles and floating combat text. All art is procedural canvas, no assets and no network requests.

Controls: **click** to select / move / attack, **Tab** next hero, **arrows/WASD** cursor, **Enter** confirm, **A** ability, **U** undo move, **E** end turn, **Esc** cancel, **M** mute.

## Run it

```sh
node serve.ts   # then open http://localhost:8080
```

Or open `game/index.html` directly in Chrome.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
