# Farm Portfolio Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zetinhere/token-radar-01-v3/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zetinhere/token-radar-01-v3/reward.svg)](https://make.fun/bounty/token-radar-01)

A decision-first token launch radar for the [make.fun token-radar-01 bounty](https://make.fun/bounty/token-radar-01):
instead of only ranking pre-token protocols, it sizes them into a diversified
farming portfolio for your capital, weekly time budget and risk appetite.

- **Portfolio simulator** — capital presets/slider ($100–$50k), hours/week and
  risk appetite build a capped, category-diversified position list with EV
  range, setup/upkeep time and gas estimate.
- **Efficiency frontier** — EV per dollar vs EV per upkeep hour (pure SVG),
  bubble = TVL, colour = risk tier.
- **Risk tiers** — Blue-chip likely / Momentum / Long-shot, with plain-language
  rationale and top names.
- **Full board** — all 197 eligible pre-token protocols from the sealed
  snapshot (40/40 house watchlist covered), sortable and filterable, each with
  a concrete farm plan (setup, weekly upkeep, exit discipline), a detail view
  showing how its implied value is built, and a 2–3 protocol compare tray.

## Model

Implied value = TVL × category multiple calibrated from the snapshot itself
(median market-cap/TVL of the 51 live-token protocols, thin categories shrunk
toward the global median), adjusted for 7-day momentum, age without a token,
and chain breadth. A launch-probability proxy (category prior moved by size,
growth, age, breadth) gives an EV pool assuming a 15% community allocation and
~3× active-points weighting over passive TVL. No protocol name is hardcoded.
Implied value is this entry's claim, never make.fun's.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only. Writes `board.json`, `data.js`, `dashboard/`,
`screenshots/` and `dossier.json` to the output directory. The dashboard works
offline from `file://` with no network, fonts or CDN.

MIT licensed. Built for make.fun.
