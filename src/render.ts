/**
 * Draws every player's path in every round on top of each other, from the files in data/.
 *
 *   npx tsx src/render.ts [--map=dust2] [--together] [--as=wallpaper] [--text=full|name|none]
 *                         [--side=CT|T] [--seconds=20|all] [--dots] [--size=3840x2160] [--out=out]
 *
 * --as       wallpaper 3840×2160 · ultrawide 5120×2160 · phone 1440×3120 ·
 *            film 1080×1200 MP4 + GIF (needs ffmpeg)
 * --map      one map; without it, one file per map
 * --together all the maps in one picture (not for films)
 * --text     full: map, numbers and event · name: the map's name · none: only the paths
 * --side     only the CTs or only the Ts
 * --seconds  how much of each round to draw; "all" is until death or the end of the round
 * --dots     a still also shows where everyone stood at that second
 *
 * The text is set in Bahnschrift, which Windows has; elsewhere it falls back to sans-serif.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
	SAMPLES_PER_SECOND, SIDE_COLORS, Light, blankCanvas, fitBounds, gridBoxes, paintDots, tripBounds,
	type Box, type Trip,
} from "./path-art.ts";

const EVENT = "PGL Major Singapore 2026";
const DATA = fileURLToPath(new URL("../data/", import.meta.url));
const FORMATS = {
	wallpaper: { width: 3840, height: 2160, text: "none" },
	ultrawide: { width: 5120, height: 2160, text: "none" },
	phone: { width: 1440, height: 3120, text: "none" },
	film: { width: 1080, height: 1200, text: "full" },
} as const;
type Format = keyof typeof FORMATS;

const args = process.argv.slice(2);
const KNOWN = ["out", "as", "map", "together", "text", "side", "seconds", "dots", "size"];
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=") ?? null;
const fail = (why: string): never => {
	console.error(`${why}\nSee the top of src/render.ts for the options.`);
	process.exit(1);
};

const unknown = args.find((a) => !KNOWN.includes(a.replace(/^--/, "").split("=")[0]));
if (unknown) fail(`unknown argument: ${unknown}`);
const OUT = flag("out") ?? "out";
const AS = (flag("as") ?? "wallpaper") as Format;
if (!(AS in FORMATS)) fail(`unknown --as: ${AS}`);
const TEXT = flag("text") ?? FORMATS[AS].text;
if (!["full", "name", "none"].includes(TEXT)) fail("--text is full, name or none");
const SIDE = flag("side");
if (SIDE && SIDE !== "CT" && SIDE !== "T") fail("--side is CT or T");
const TOGETHER = args.includes("--together"), DOTS = args.includes("--dots");
if (AS === "film" && TOGETHER) fail("--together is for stills");
const size = (flag("size") ?? `${FORMATS[AS].width}x${FORMATS[AS].height}`).match(/^(\d+)x(\d+)$/) ?? fail("--size is WxH");
const W = Number(size[1]), H = Number(size[2]);
if (AS === "film" && (W % 2 || H % 2)) fail("a film needs an even width and height");
const seconds = flag("seconds") ?? "20";
if (seconds !== "all" && !(Number(seconds) > 0)) fail("--seconds is a number or all");
if (AS === "film" && seconds === "all") fail("a film needs a number of seconds");
/** The last sample drawn; sample 0 is the end of freeze time. */
const END = seconds === "all" ? Infinity : Number(seconds) * SAMPLES_PER_SECOND;

interface MapTrips { map: string; rounds: number; trips: Trip[] }

const title = (map: string) => map[0].toUpperCase() + map.slice(1);
const nf = (n: number) => n.toLocaleString("en-US");
const css = (side: 0 | 1) => `rgb(${SIDE_COLORS[side].join(",")})`;
const svg = (body: string) =>
	Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Bahnschrift, sans-serif" fill="#fafafa">${body}</svg>`);

/** One line of a data file is one player in one round: game,round,side,player,x y z;x y z;… */
async function loadMap(map: string): Promise<MapTrips> {
	const trips: Trip[] = [], rounds = new Set<string>();
	let header = true;
	for await (const line of createInterface({ input: createReadStream(join(DATA, `${map}.csv`)), crlfDelay: Infinity })) {
		if (header) { header = false; continue; }
		const [game, round, side, , path] = line.split(",");
		if (!path || (SIDE && side !== SIDE)) continue;
		rounds.add(`${game}:${round}`);
		// The game's y points up, a picture's down.
		trips.push({ side: side === "CT" ? 0 : 1, points: path.split(";").map((p) => { const [x, y] = p.split(" "); return [Number(x), -Number(y)]; }) });
	}
	return { map, rounds: rounds.size, trips };
}

/** Line width: at screen size a line is a pixel; in a larger picture it keeps its share. */
const lineSigma = (scale: number) => Math.max(0, (scale - 1.2) * 0.2);

async function still(maps: MapTrips[], file: string) {
	const u = Math.min(W, H) / 100, tall = H > W;
	// Upright pictures carry the text as a block under the map; wide ones have room for it in the corner.
	const margin = tall ? 7 * u : 5 * u;
	const bottom = TEXT === "none" ? margin : tall ? 26 * u : maps.length > 1 ? 13 * u : margin;
	const area: Box = { x: margin, y: margin, w: W - 2 * margin, h: H - margin - bottom };
	const boxes = gridBoxes(maps.length, area, 4 * u);
	const light = new Light(W, H);
	const placed = maps.map((m, i) => {
		const longest = m.trips.reduce((n, t) => Math.max(n, t.points.length - 1), 0);
		const end = Math.min(END, longest);
		const fit = fitBounds(tripBounds(m.trips, end + 1), boxes[i]);
		light.trips(m.trips, fit, 0, end);
		return { trips: m.trips, fit, end };
	});
	// Scale 1 is five game units to a pixel, as on the game's own radars.
	const scale = Math.min(...placed.map((p) => p.fit.k)) * 5;
	light.blur(lineSigma(scale));
	const out = blankCanvas(W, H);
	// Each map lit by its own busiest routes; a margin catches the few trips outside its box.
	const pad = maps.length > 1 ? 2 * u : Math.max(W, H);
	placed.forEach((_, i) => {
		const b = boxes[i];
		light.paint(out, { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }, light.reference(b));
	});
	if (DOTS) for (const p of placed) paintDots(out, W, H, p.trips, p.fit, p.end, Math.max(1.5, scale * 1.6));

	let image = sharp(out, { raw: { width: W, height: H, channels: 3 }, limitInputPixels: false });
	if (TEXT !== "none") {
		const rounds = maps.reduce((n, m) => n + m.rounds, 0), trips = maps.reduce((n, m) => n + m.trips.length, 0);
		const name = maps.length === 1 ? title(maps[0].map) : "Every step";
		const big = tall ? 11 * u : 5.5 * u, small = tall ? 2.6 * u : 1.7 * u, base = H - (tall ? 8 : 5) * u;
		image = image.composite([{
			input: svg(TEXT === "name"
				? `<text x="${margin}" y="${base}" font-size="${big}" font-weight="700">${name}</text>`
				: `<text x="${margin}" y="${base - small * 2.2}" font-size="${big}" font-weight="700">${name}</text>` +
					`<text x="${margin}" y="${base}" font-size="${small}" opacity=".75">${nf(rounds)} rounds, ${nf(trips)} trips</text>` +
					`<text x="${W - margin}" y="${base}" font-size="${small}" opacity=".75" text-anchor="end">${EVENT}</text>`),
		}]);
	}
	await image.png({ compressionLevel: 9 }).toFile(file);
	console.log(file);
}

async function run(command: string, argv: string[]) {
	const [code] = await once(spawn(command, argv, { stdio: "inherit" }), "close");
	if (code) throw new Error(`${command} exited with ${code}`);
}

async function film(m: MapTrips, base: string) {
	const FPS = 25, SPEED = 2.5, HOLD = 2 * FPS;
	const frames = Math.round((END / SAMPLES_PER_SECOND / SPEED) * FPS);
	const at = (f: number) => (f / frames) * END;
	const box: Box = TEXT === "none" ? { x: 40, y: 40, w: W - 80, h: H - 80 } : { x: 40, y: 130, w: W - 80, h: H - 220 };
	const full: Box = { x: 0, y: 0, w: W, h: H };
	const fit = fitBounds(tripBounds(m.trips, END + 1), box);
	// Lit by the finished picture from the first frame, so the light doesn't change as it fills.
	const finished = new Light(W, H);
	finished.trips(m.trips, fit, 0, END);
	const ref = finished.reference(full);

	const name = `<text x="40" y="78" font-size="58" font-weight="700">${title(m.map)}</text>`;
	const overlay = (s: number) => sharp(svg(TEXT === "none" ? "" : TEXT === "name" ? name : name +
		`<text x="40" y="112" font-size="25" opacity=".72">${nf(m.rounds)} rounds, ${nf(m.trips.length)} trips</text>` +
		`<text x="${W - 40}" y="82" font-size="58" text-anchor="end">${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}</text>` +
		`<circle cx="48" cy="${H - 44}" r="7" fill="${css(0)}"/><text x="64" y="${H - 35}" font-size="25" opacity=".85">CT</text>` +
		`<circle cx="118" cy="${H - 44}" r="7" fill="${css(1)}"/><text x="134" y="${H - 35}" font-size="25" opacity=".85">T</text>` +
		`<text x="${W - 40}" y="${H - 35}" font-size="25" opacity=".72" text-anchor="end">${EVENT}</text>`)).ensureAlpha().raw().toBuffer();
	const overlays = await Promise.all(Array.from({ length: Math.floor(END / SAMPLES_PER_SECOND) + 1 }, (_, s) => overlay(s)));

	const light = new Light(W, H), out = blankCanvas(W, H);
	const draw = (f: number, dots: boolean) => {
		light.paint(out, full, ref, 0.8);
		if (dots) paintDots(out, W, H, m.trips, fit, at(f), 1.5);
		const text = overlays[Math.min(overlays.length - 1, Math.floor(at(f) / SAMPLES_PER_SECOND + 0.001))];
		for (let i = 0; i < W * H; i++) {
			const a = text[i * 4 + 3] / 255;
			if (a) for (let j = 0; j < 3; j++) out[i * 3 + j] = out[i * 3 + j] * (1 - a) + text[i * 4 + j] * a;
		}
	};

	const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-",
		"-c:v", "libx264", "-crf", "20", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", `${base}.mp4`], { stdio: ["pipe", "inherit", "inherit"] });
	const closed = once(ff, "close");
	const send = async () => { if (!ff.stdin.write(Buffer.from(out))) await once(ff.stdin, "drain"); };
	for (let f = 0; f <= frames; f++) {
		if (f) light.trips(m.trips, fit, at(f - 1), at(f));
		draw(f, true);
		await send();
	}
	draw(frames, false);
	for (let i = 0; i < HOLD; i++) await send();
	ff.stdin.end();
	const [code] = await closed;
	if (code) throw new Error(`ffmpeg exited with ${code}`);
	await run("ffmpeg", ["-y", "-loglevel", "error", "-i", `${base}.mp4`, "-vf",
		"fps=16,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", `${base}.gif`]);
	console.log(`${base}.mp4, .gif`);
}

const all = (await readdir(DATA)).filter((f) => f.endsWith(".csv")).map((f) => f.slice(0, -4));
const only = flag("map")?.toLowerCase().replace(/^de_/, "");
if (only && !all.includes(only)) fail(`no data for ${only}; there is ${all.join(", ")}`);
const maps: MapTrips[] = [];
for (const map of only ? [only] : all) maps.push(await loadMap(map));
maps.sort((a, b) => b.trips.length - a.trips.length);
console.log(maps.map((m) => `${title(m.map)}: ${nf(m.rounds)} rounds, ${nf(m.trips.length)} trips`).join("\n"));

await mkdir(OUT, { recursive: true });
const suffix = [SIDE?.toLowerCase(), AS, TEXT === "none" ? "no-text" : TEXT === "name" ? "name" : "text"].filter(Boolean).join("-");
if (TOGETHER) await still(maps, join(OUT, `all-maps-${suffix}.png`));
else for (const m of maps) {
	const base = join(OUT, `${m.map}-${suffix}`);
	if (AS === "film") await film(m, base);
	else await still([m], `${base}.png`);
}
