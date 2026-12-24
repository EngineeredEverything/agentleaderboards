# AgentLeaderboards brand: the Woven Atlas

One look across every page: a woven survey map. Navy ink, linen paper, copper thread.
The homepage hero is the fullest expression; every other page uses the same tokens.

## Mark and wordmark
- **Mark:** the woven A/L monogram (linen A, copper L on navy). Files: `icon-512.png`,
  `icon-192.png`, `apple-touch-icon.png`, `favicon.ico`. Don't recolour or outline it.
- **Wordmark:** "Agent" in the text colour + "Leaderboards" in copper, serif, bold.
  In the nav the mark (30 px, 7 px radius) sits left of the wordmark.
- **Share image:** `og.png` (1200x630), source `scripts/og.html`.

## Colour tokens (`pipeline/templates.js`, `:root`)
| token | night (default) | linen (light mode) | use |
|---|---|---|---|
| `--bg` | `#0e1729` | `#f4ecdc` + linen texture | page |
| `--panel` | `#152038` | `#fbf7ee` | cards, tables, nav |
| `--panel2` | `#1c2944` | `#efe5d0` | table heads, inputs |
| `--border` | `#2e3d5e` | `#d6c7a6` | hairlines |
| `--text` | `#f2e8d5` | `#1c2940` | body |
| `--muted` | `#b7b1a3` | `#4f5666` | secondary |
| `--accent` | `#e2925a` | `#a3501f` | copper: brand, active nav, picks |
| `--accent2` | `#9cbcec` | `#2a4d8a` | indigo: links, bars |
| `--good` | `#76c793` | `#276b3f` | gains, value picks |
| `--warn` | `#e8735a` | `#b3371f` | losses, warnings |

Every text/background pair above passes WCAG AA (lowest: light accent on panel2, 4.5:1).
The hero poster keeps its own fixed paper palette in both modes (see `pipeline/hero.js` `P`).

Badges: navy label (`#0e1729`), value colour by rank: #1 copper `#a3501f`, top 3 green
`#276b3f`, top 10 indigo `#2a4d8a`, else slate `#5a6170` (white text, all ≥ 5.6:1).

## Type
- Headings: `--serif` (Iowan Old Style, Palatino, Georgia).
- Body and UI: `--sans` (system UI stack). Numbers: tabular figures.
- Code and data ids: `--mono`.
No web fonts: nothing extra to download.

## Characters
Original machine explorers per provider (Alidade, Epicycle, Refractor, ...). No vendor
logos, brand colours or mascots; no national stereotypes. See the plan doc's character bible.

## Voice
Plain, sourced, honest about uncertainty. Say what a number is ("pts behind #1",
"$ per 1M tokens, blended"); never call overlapping intervals a tie; blank beats a guess.

## For bots
Style never replaces data: every number on a page is also in `/api/v1/*.json`,
`/leaderboard.md` and `/llms.txt`; the homepage links `/api/v1/hero.json` as `rel=alternate`.
