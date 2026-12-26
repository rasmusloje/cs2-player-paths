/** Where things go: from the game's coordinates to a place on the canvas. */
import type { Point, Trip } from "./data.ts";

/** A rectangle on the canvas, in pixels. */
export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** The area some trips cover, in game units. */
export interface Bounds {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** How to get from game units to pixels: multiply by the scale, then add the offset. */
export interface Fit {
	scale: number;
	offsetX: number;
	offsetY: number;
}

export function toCanvas([x, y]: Point, fit: Fit): Point {
	return [x * fit.scale + fit.offsetX, y * fit.scale + fit.offsetY];
}

/** The area covered by the first `sampleCount` samples of every trip. */
export function tripBounds(trips: readonly Trip[], sampleCount: number): Bounds {
	const allX: number[] = [];
	const allY: number[] = [];

	for (const { points } of trips) {
		const count = Math.min(points.length, sampleCount);
		for (let i = 0; i < count; i++) {
			allX.push(points[i][0]);
			allY.push(points[i][1]);
		}
	}
	if (allX.length === 0) throw new Error("no positions to draw");

	const sortedX = Float64Array.from(allX).sort();
	const sortedY = Float64Array.from(allY).sort();

	// Leave out the outermost 0.03% on each edge: a few stray positions lie outside the map.
	return {
		left: percentile(sortedX, 0.0003),
		right: percentile(sortedX, 0.9997),
		top: percentile(sortedY, 0.0003),
		bottom: percentile(sortedY, 0.9997),
	};
}

function percentile(sorted: Float64Array, share: number): number {
	return sorted[Math.round((sorted.length - 1) * share)];
}

/** Makes the bounds as large as the box allows, and centres them in it. */
export function fitBounds(bounds: Bounds, box: Box): Fit {
	const width = Math.max(1, bounds.right - bounds.left);
	const height = Math.max(1, bounds.bottom - bounds.top);
	const scale = Math.min(box.width / width, box.height / height);

	return {
		scale,
		offsetX: box.x + (box.width - width * scale) / 2 - bounds.left * scale,
		offsetY: box.y + (box.height - height * scale) / 2 - bounds.top * scale,
	};
}

/**
 * Where a player is at a given sample, or null when the trip has ended.
 * The sample can be a fraction: 2.5 is halfway along the curve between samples 2 and 3.
 */
export function pointAt(points: readonly Point[], sample: number): Point | null {
	const lastIndex = points.length - 1;
	if (lastIndex < 0 || sample < 0 || sample > lastIndex) return null;

	const index = Math.min(Math.floor(sample), Math.max(0, lastIndex - 1));
	const fraction = sample - index;
	if (fraction === 0) return points[index];

	const start = points[index];
	const end = points[index + 1];
	const before = points[index - 1] ?? start;
	const after = points[index + 2] ?? end;

	return [
		curve(before[0], start[0], end[0], after[0], fraction),
		curve(before[1], start[1], end[1], after[1], fraction),
	];
}

/**
 * A smooth curve from `start` to `end` (a Catmull-Rom spline), where `t` goes from 0 to 1.
 * It has half the usual tension: the usual swings wide when a player turns on the spot.
 */
function curve(before: number, start: number, end: number, after: number, t: number): number {
	const startSlope = (end - before) / 4;
	const endSlope = (after - start) / 4;
	const t2 = t * t;
	const t3 = t2 * t;

	return (
		(2 * t3 - 3 * t2 + 1) * start +
		(t3 - 2 * t2 + t) * startSlope +
		(3 * t2 - 2 * t3) * end +
		(t3 - t2) * endSlope
	);
}

/**
 * Splits an area into one box per map. The rows are as even as possible, with the longer ones
 * in the middle: seven maps in a wide picture become a row of four and a row of three.
 */
export function gridBoxes(count: number, area: Box, gap: number): Box[] {
	const rowCount = bestRowCount(count, area, gap);
	const shortRow = Math.floor(count / rowCount);
	const longRowCount = count % rowCount;
	const firstLongRow = Math.floor((rowCount - longRowCount) / 2);
	const columnCount = shortRow + (longRowCount > 0 ? 1 : 0);

	const width = (area.width - gap * (columnCount - 1)) / columnCount;
	const height = (area.height - gap * (rowCount - 1)) / rowCount;

	const boxes: Box[] = [];
	for (let row = 0; row < rowCount; row++) {
		const isLongRow = row >= firstLongRow && row < firstLongRow + longRowCount;
		const boxesInRow = isLongRow ? shortRow + 1 : shortRow;
		const rowStart = area.x + (area.width - boxesInRow * width - (boxesInRow - 1) * gap) / 2;

		for (let column = 0; column < boxesInRow; column++) {
			boxes.push({
				x: rowStart + column * (width + gap),
				y: area.y + row * (height + gap),
				width,
				height,
			});
		}
	}
	return boxes;
}

/** The number of rows that leaves the most room for each map. */
function bestRowCount(count: number, area: Box, gap: number): number {
	let best = 1;
	let bestSize = 0;

	for (let rows = 1; rows <= count; rows++) {
		const columns = Math.ceil(count / rows);
		const width = (area.width - gap * (columns - 1)) / columns;
		const height = (area.height - gap * (rows - 1)) / rows;
		const size = Math.min(width, height);
		if (size > bestSize) {
			bestSize = size;
			best = rows;
		}
	}
	return best;
}
