/** Draws the rounds of one map as a film, where the paths grow second by second. Needs ffmpeg. */
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import sharp from "sharp";
import { blankCanvas, paintDots, paintOverlay } from "./canvas.ts";
import { SIDE_COLORS, type Side } from "./colors.ts";
import { SAMPLES_PER_SECOND, type MapData } from "./data.ts";
import { fitBounds, tripBounds, type Box } from "./geometry.ts";
import { EVENT, countsText, mapTitle, svgLayer, textLine } from "./labels.ts";
import { Light } from "./light.ts";
import type { Options } from "./options.ts";

const FRAMES_PER_SECOND = 25;
/** The film runs 2.5 times as fast as the game. */
const SPEED = 2.5;
/** How long the finished picture stays at the end, in seconds. */
const HOLD_SECONDS = 2;

// The space around the map, in pixels.
const MARGIN = 40;
const HEADER = 90;
const FOOTER = 50;

/** Writes `<basePath>.mp4` and `<basePath>.gif`. */
export async function renderFilm(map: MapData, options: Options, basePath: string) {
	const { width, height, seconds } = options;
	const lastSample = seconds * SAMPLES_PER_SECOND;
	const frameCount = Math.max(1, Math.round((seconds / SPEED) * FRAMES_PER_SECOND));
	const sampleAt = (frame: number) => (frame / frameCount) * lastSample;

	const wholePicture: Box = { x: 0, y: 0, width, height };
	const fit = fitBounds(tripBounds(map.trips, lastSample + 1), mapBox(options));

	// Measure the light on the finished picture and use it for every frame.
	// Otherwise the first paths would fade as more are added.
	const finished = new Light(width, height);
	finished.addTrips(map.trips, fit, 0, lastSample);
	const fullLight = finished.busiest(wholePicture);

	const labels = await drawLabels(map, options);
	const light = new Light(width, height);
	const canvas = blankCanvas(width, height);

	const drawFrame = (sample: number, withDots: boolean) => {
		light.paint(canvas, wholePicture, fullLight, 0.8);
		if (withDots) paintDots(canvas, map.trips, fit, sample, 1.5);

		// The small addition keeps a rounding error from showing the second before.
		const second = Math.floor(sample / SAMPLES_PER_SECOND + 0.001);
		paintOverlay(canvas, labels[Math.min(second, labels.length - 1)]);
	};

	const video = await startVideo(`${basePath}.mp4`, width, height);
	for (let frame = 0; frame <= frameCount; frame++) {
		if (frame > 0) light.addTrips(map.trips, fit, sampleAt(frame - 1), sampleAt(frame));
		drawFrame(sampleAt(frame), true);
		await video.addFrame(canvas.pixels);
	}

	// End on the paths alone.
	drawFrame(lastSample, false);
	for (let i = 0; i < HOLD_SECONDS * FRAMES_PER_SECOND; i++) {
		await video.addFrame(canvas.pixels);
	}
	await video.finish();

	await convertToGif(`${basePath}.mp4`, `${basePath}.gif`);
	console.log(`${basePath}.mp4, .gif`);
}

function mapBox({ width, height, text }: Options): Box {
	const header = text === "none" ? 0 : HEADER;
	const footer = text === "none" ? 0 : FOOTER;
	return {
		x: MARGIN,
		y: MARGIN + header,
		width: width - 2 * MARGIN,
		height: height - 2 * MARGIN - header - footer,
	};
}

/** The text for each second of the film, since the clock changes: transparent, four bytes per pixel. */
async function drawLabels(map: MapData, options: Options): Promise<Uint8Array[]> {
	const { width, height, seconds } = options;
	const labels: Uint8Array[] = [];

	for (let second = 0; second <= Math.floor(seconds); second++) {
		const svg = svgLayer(width, height, labelElements(map, options, second));
		labels.push(await sharp(svg).ensureAlpha().raw().toBuffer());
	}
	return labels;
}

function labelElements(map: MapData, { width, height, text, side }: Options, second: number): string[] {
	if (text === "none") return [];

	const title = textLine(MARGIN, 78, mapTitle(map.name), { size: 58, bold: true });
	if (text === "name") return [title];

	const right = width - MARGIN;
	const bottomLine = height - 35;
	return [
		title,
		textLine(MARGIN, 112, countsText(map.roundCount, map.trips.length), { size: 25, opacity: 0.72 }),
		textLine(right, 82, formatClock(second), { size: 58, alignRight: true }),
		...legend(side ? [side] : ["CT", "T"], bottomLine),
		textLine(right, bottomLine, EVENT, { size: 25, opacity: 0.72, alignRight: true }),
	];
}

/** A dot in its colour and a name for each side in the film. */
function legend(sides: Side[], bottomLine: number): string[] {
	return sides.flatMap((side, index) => {
		const x = 48 + index * 70;
		return [
			`<circle cx="${x}" cy="${bottomLine - 9}" r="7" fill="rgb(${SIDE_COLORS[side].join(",")})"/>`,
			textLine(x + 16, bottomLine, side, { size: 25, opacity: 0.85 }),
		];
	});
}

/** 65 becomes "1:05". */
function formatClock(totalSeconds: number): string {
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = String(totalSeconds % 60).padStart(2, "0");
	return `${minutes}:${seconds}`;
}

/** Starts ffmpeg, which makes an MP4 of the frames it is given one by one. */
async function startVideo(file: string, width: number, height: number) {
	const input = [
		"-f", "rawvideo",
		"-pix_fmt", "rgb24",
		"-s", `${width}x${height}`,
		"-r", String(FRAMES_PER_SECOND),
		"-i", "-",
	];
	const output = [
		// Video players expect BT.709 colours at this size. Say so in the file too, so none has to guess.
		"-vf", "scale=out_color_matrix=bt709:out_range=tv,setparams=color_primaries=bt709:color_trc=bt709",
		"-c:v", "libx264",
		"-crf", "20",
		"-preset", "medium",
		"-pix_fmt", "yuv420p",
		"-movflags", "+faststart",
		file,
	];
	const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", ...input, ...output], {
		stdio: ["pipe", "inherit", "inherit"],
	});
	await waitForStart(ffmpeg);
	const closed = once(ffmpeg, "close");

	return {
		async addFrame(pixels: Uint8Array) {
			// A copy, since the next frame is drawn in the same place.
			const hasRoom = ffmpeg.stdin.write(Buffer.from(pixels));
			if (!hasRoom) await once(ffmpeg.stdin, "drain");
		},
		async finish() {
			ffmpeg.stdin.end();
			const [exitCode] = await closed;
			if (exitCode !== 0) throw new Error(`ffmpeg stopped with code ${exitCode}`);
		},
	};
}

/** Throws an error that says what is wrong when ffmpeg can't be started, such as when it is not installed. */
async function waitForStart(ffmpeg: ChildProcess) {
	try {
		await once(ffmpeg, "spawn");
	} catch (error) {
		throw new Error(`a film needs ffmpeg (https://ffmpeg.org), which did not start: ${(error as Error).message}`);
	}
}

/** A smaller copy with 16 frames a second and 64 colours, to keep the file size down. */
async function convertToGif(videoFile: string, gifFile: string) {
	const filter = [
		"fps=16,scale=720:-1:flags=lanczos,split[a][b]",
		"[a]palettegen=max_colors=64:stats_mode=full[palette]",
		"[b][palette]paletteuse=dither=none:diff_mode=rectangle",
	].join(";");

	const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-i", videoFile, "-vf", filter, gifFile], {
		stdio: "inherit",
	});
	const [exitCode] = await once(ffmpeg, "close");
	if (exitCode !== 0) throw new Error(`ffmpeg stopped with code ${exitCode}`);
}
