/** Draws a still picture of one map, or of all of them together, and saves it as a PNG. */
import sharp from "sharp";
import { blankCanvas, paintDots } from "./canvas.ts";
import { SAMPLES_PER_SECOND, type MapData } from "./data.ts";
import { fitBounds, gridBoxes, tripBounds, type Box } from "./geometry.ts";
import { EVENT, countsText, mapTitle, svgLayer, textLine } from "./labels.ts";
import { Light } from "./light.ts";
import type { Options } from "./options.ts";

export async function renderPicture(maps: MapData[], options: Options, file: string) {
	const { width, height } = options;
	const layout = planLayout(maps.length, options);

	const light = new Light(width, height);
	const placedMaps = maps.map((map, index) => {
		const box = layout.mapBoxes[index];
		const longestTrip = Math.max(0, ...map.trips.map((trip) => trip.points.length - 1));
		const lastSample = Math.min(options.seconds * SAMPLES_PER_SECOND, longestTrip);
		const fit = fitBounds(tripBounds(map.trips, lastSample + 1), box);

		light.addTrips(map.trips, fit, 0, lastSample);
		return { trips: map.trips, box, fit, lastSample };
	});

	// 1 is five game units to a pixel, as on the game's own radars. There, a line is one pixel wide,
	// and in a larger picture it gets wider along with the map.
	const zoom = Math.min(...placedMaps.map((map) => map.fit.scale)) * 5;
	light.blur(Math.max(0, (zoom - 1.2) * 0.2));

	const canvas = blankCanvas(width, height);
	for (const { box } of placedMaps) {
		// Each map is lit by its own busiest routes, so a map with fewer rounds is not darker.
		light.paint(canvas, grow(box, layout.mapPadding), light.busiest(box), 0.85);
	}
	if (options.dots) {
		const radius = Math.max(1.5, zoom * 1.6);
		for (const { trips, fit, lastSample } of placedMaps) {
			paintDots(canvas, trips, fit, lastSample, radius);
		}
	}

	let image = sharp(canvas.pixels, { raw: { width, height, channels: 3 }, limitInputPixels: false });
	if (options.text !== "none") {
		image = image.composite([{ input: drawText(maps, options, layout), limitInputPixels: false }]);
	}
	await image.png({ compressionLevel: 9 }).toFile(file);
	console.log(file);
}

type Layout = ReturnType<typeof planLayout>;

/** Everything is measured in units of 1% of the shorter side, so it looks the same at any size. */
function planLayout(mapCount: number, { width, height, text }: Options) {
	const unit = Math.min(width, height) / 100;
	const isTall = height > width;
	const margin = (isTall ? 7 : 5) * unit;

	// A tall picture has its text under the map. A wide one has room for it in the corner,
	// unless there are several maps.
	let bottomMargin = margin;
	if (text !== "none") {
		if (isTall) bottomMargin = 26 * unit;
		else if (mapCount > 1) bottomMargin = 13 * unit;
	}

	const mapArea: Box = {
		x: margin,
		y: margin,
		width: width - 2 * margin,
		height: height - margin - bottomMargin,
	};

	return {
		unit,
		isTall,
		margin,
		mapBoxes: gridBoxes(mapCount, mapArea, 4 * unit),
		// Room for the few trips that go outside their map's box. A single map has the whole picture.
		mapPadding: mapCount > 1 ? 2 * unit : Math.max(width, height),
	};
}

function drawText(maps: MapData[], { width, height, text }: Options, { unit, isTall, margin }: Layout): Buffer {
	const title = maps.length === 1 ? mapTitle(maps[0].name) : "Every step";
	const titleSize = (isTall ? 11 : 5.5) * unit;
	const smallSize = (isTall ? 2.6 : 1.7) * unit;
	const bottomLine = height - (isTall ? 8 : 5) * unit;

	if (text === "name") {
		return svgLayer(width, height, [textLine(margin, bottomLine, title, { size: titleSize, bold: true })]);
	}

	const roundCount = maps.reduce((total, map) => total + map.roundCount, 0);
	const tripCount = maps.reduce((total, map) => total + map.trips.length, 0);
	const small = { size: smallSize, opacity: 0.75 };

	return svgLayer(width, height, [
		textLine(margin, bottomLine - smallSize * 2.2, title, { size: titleSize, bold: true }),
		textLine(margin, bottomLine, countsText(roundCount, tripCount), small),
		textLine(width - margin, bottomLine, EVENT, { ...small, alignRight: true }),
	]);
}

function grow(box: Box, padding: number): Box {
	return {
		x: box.x - padding,
		y: box.y - padding,
		width: box.width + 2 * padding,
		height: box.height + 2 * padding,
	};
}
