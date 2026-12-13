# senja-tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/atjehtronics/senja-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/atjehtronics/senja-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Senja Tactics — Hold the Last Fort.** An original turn-based tactics game:
five heroes hold the west bank of a river at dusk against a seven-strong
enemy force led by Warlord Kargath. Every unit acts one by one in
**initiative (SPD) order** — the turn ribbon across the top always shows who
is next and who has already acted. On your unit's turn, click a **blue tile**
to move (hovering previews the **red attack range** from that tile and a
damage forecast), then click a red-ringed enemy to strike, a green-ringed
ally to heal, or WAIT.

Terrain matters: forest grants DEF+2, hills DEF+1 and ATK+1, the fort and
village heal each turn, and the river can only be crossed at the bridge.
Archers shoot at range 2–3 and can never fire point-blank, the mage's ember
splashes neighbours, the cleric mends 10 HP, and any defender who can reach
you **counterattacks** — the forecast panel warns you before you commit.
The enemy AI picks targets by damage, kills, counter risk and cover.
Defeat the whole enemy force to win; lose all five heroes and the fort falls.

No libraries, no network, no image or audio files — every sprite is drawn in
code and every sound is synthesised with WebAudio.

## Play

Open `game/index.html` in a desktop browser, or serve it (below).

| Input | What it does |
| --- | --- |
| Click a blue tile | Move the active unit (MOV budget, terrain costs) |
| Hover a blue tile | Preview red attack range + damage forecast |
| Click red-ringed enemy | Attack (counterattack may follow) |
| Click green-ringed ally | Heal (cleric only, 10 HP) |
| Arrow keys + Enter | Move the cursor / confirm |
| Space | Wait — end this unit's turn |
| U | Undo the move (before attacking) |
| H | Help |
| R | Restart |
| M | Sound on/off |

Seeded battles: `game/index.html?seed=42`.
Screenshot staging: `?shot=cover|attack|enemy|victory`.

## Screenshots

1. `1-cover.jpg` — Lila the Archer's turn: blue movement range, red bow
   range 2–3 previewed from the hovered tile, forecast vs Rook, turn-order
   ribbon, both forces on the river map.
2. `2-attack.jpg` — Bara the Knight strikes Ghor the Brute on the bridge:
   damage floater, slash, HP bars, counterattack forecast.
3. `3-enemy-turn.jpg` — enemy turn: Warlord Kargath's red movement range,
   acted units ticked in the ribbon, one raider already defeated.
4. `4-victory.jpg` — victory banner: won in 8 rounds, all five heroes
   standing, 7 KOs, fallen enemies marked on the map.

## Run the dossier program

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
node serve.ts   # then open http://localhost:8080
```

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with the
vendored `vendor/makefun-game.ts` library, copied from the kit unchanged.

## License

MIT — see `LICENSE`.
