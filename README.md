# cs2-player-paths

Every player's path in every round of the PGL Major Singapore 2026, drawn on top of each other. CTs are blue, Ts are yellow. There is no map image behind it: the shape is only from where the players ran.

<p align="center">
  <img src="docs/dust2.gif" width="640" alt="Dust2: the first 20 seconds of all 938 rounds">
</p>
<p align="center">
  <img src="docs/mirage.gif" width="32%" alt="Mirage: the first 20 seconds of every round">
  <img src="docs/ancient.gif" width="32%" alt="Ancient: the first 20 seconds of every round">
  <img src="docs/cache.gif" width="32%" alt="Cache: the first 20 seconds of every round">
  <img src="docs/inferno.gif" width="32%" alt="Inferno: the first 20 seconds of every round">
  <img src="docs/nuke.gif" width="32%" alt="Nuke: the first 20 seconds of every round">
  <img src="docs/anubis.gif" width="32%" alt="Anubis: the first 20 seconds of every round">
</p>

The first 20 seconds of every round, all at once. Each dot is one player.

## Where it comes from

The idea started as a blog post: **[Every Step at the Singapore Major, Map by Map](https://cs2settings.com/blog/singapore-major-every-step)** on CS2Settings. We then showed the pictures on Reddit, in r/GlobalOffensive and r/dataisbeautiful, and many people asked for the full-size files and how they were made. So here are the code and all the positions behind them.

**Only want the pictures?** Pick a map and a format [at the bottom of the blog post](https://cs2settings.com/blog/singapore-major-every-step#wallpapers-and-gifs), or take them all from [Releases](../../releases): wallpapers (4K, ultrawide, phone), GIFs and videos, with and without text.

## Draw them yourself

You need [Node.js](https://nodejs.org) 20.9 or newer, and [ffmpeg](https://ffmpeg.org) for the GIFs and videos.

```bash
npm install
npx tsx src/render.ts --map=dust2                  # a 4K wallpaper in out/
npx tsx src/render.ts --map=dust2 --as=phone       # 1440×3120
npx tsx src/render.ts --map=dust2 --as=film        # MP4 and GIF
npx tsx src/render.ts --together                   # all seven maps in one picture
```

| Option | Values |
| -- | -- |
| `--as` | `wallpaper`, `ultrawide`, `phone`, `film` |
| `--map` | `dust2`, `mirage`, `ancient`, `cache`, `inferno`, `nuke`, `anubis`. Left out: one file per map |
| `--together` | all the maps in one picture |
| `--text` | `full`, `name`, `none` |
| `--side` | `CT` or `T` |
| `--seconds` | how much of each round to draw: `20` is the default, `all` is until death or the end of the round |
| `--dots` | also show where everyone stood at that second |
| `--size` | any size, such as `2560x1440` |
| `--out` | the folder to write to, `out` by default |

The colours are in `src/colors.ts`. The text is set in Bahnschrift, which comes with Windows; on other systems it falls back to a sans-serif.

## The code

Start in `src/render.ts`. It reads the options, loads the maps and hands them to one of the two files that draw.

| File | What it does |
| -- | -- |
| `render.ts` | runs the whole thing |
| `options.ts` | reads the options on the command line |
| `data.ts` | reads the positions in `data/` |
| `picture.ts` | draws a still picture |
| `film.ts` | draws the MP4 and the GIF |
| `light.ts` | draws the paths as light |
| `canvas.ts` | the pixels, and the dots for the players |
| `geometry.ts` | from the game's coordinates to a place in the picture |
| `labels.ts` | the text |
| `colors.ts` | the colours |

## The data

`data/` has one text file per map. A line is one player in one round:

```
game,round,side,player,path
1,1,T,1,-657 -756 120;-741 -747 120;-865 -741 121;…
```

- `game`: which time the map was played at the Major, counted from 1.
- `round`: the round in that game.
- `side`: `CT` or `T`.
- `player`: a number that stays the same for a player through one game. Names are left out.
- `path`: `x y z` in the game's own units, twice a second. The first point is the end of freeze time, the last is death or the end of the round.

| Map | Games | Rounds | Paths |
| -- | --: | --: | --: |
| Dust2 | 44 | 938 | 9,380 |
| Mirage | 37 | 776 | 7,760 |
| Ancient | 35 | 758 | 7,580 |
| Cache | 30 | 642 | 6,420 |
| Inferno | 27 | 599 | 5,990 |
| Nuke | 22 | 493 | 4,930 |
| Anubis | 13 | 305 | 3,050 |
| **Total** | **208** | **4,511** | **45,110** |

That is 6,556,861 positions. The first 20 seconds, which the pictures show, are 1,823,174 of them.

## How it was made

1. **Demos.** A demo is the recording of a match. We read all 208 from the Major. They are not in this repository.
2. **Positions.** [demoparser2](https://github.com/LaihoE/demoparser) reads `X`, `Y`, `Z`, `is_alive` and `is_freeze_period` for every player. Demos run at 64 ticks a second, and we keep every 32nd, from the end of freeze time until the player dies or the round ends. Knife rounds, warmup and restarted rounds are left out.
3. **Lines.** Each path becomes a smooth curve through its points. Every curve adds a little light to the pixels it crosses, one layer for each side.
4. **Light.** The more players took a route, the brighter it is. It goes by the square root, so the quiet routes still show, and each map is lit by its own busiest routes.

## Licence

The code is under the [MIT licence](LICENSE). The data and the pictures are under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): use, share and change them as you like, credit CS2Settings with a link, and don't sell them.

## Credits

Made by [CS2Settings](https://cs2settings.com). Not affiliated with or endorsed by Valve, PGL or HLTV. Counter-Strike is a trademark of Valve Corporation.
