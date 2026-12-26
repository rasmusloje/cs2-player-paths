/**
 * Paths drawn as light. Every trip adds a little light to the pixels it crosses,
 * so the more players took a route, the brighter it gets.
 */
import type { Canvas } from "./canvas.ts";
import { BACKGROUND, SIDE_COLORS, type Side } from "./colors.ts";
import type { Point, Trip } from "./data.ts";
import { pointAt, toCanvas, type Box, type Fit } from "./geometry.ts";

/** How far to move along a trip for each straight piece of its curve, in samples. */
const CURVE_STEP = 0.25;

/** The amount of light that gives a side's full colour. */
export type FullLight = Record<Side, number>;

export class Light {
	readonly width: number;
	readonly height: number;
	/** The light in each pixel. The sides are kept apart, since each has its own colour. */
	private readonly layers: Record<Side, Float32Array>;

	constructor(width: number, height: number) {
		this.width = width;
		this.height = height;
		this.layers = {
			CT: new Float32Array(width * height),
			T: new Float32Array(width * height),
		};
	}

	/** Adds the part of every trip between two samples. */
	addTrips(trips: readonly Trip[], fit: Fit, fromSample: number, toSample: number) {
		for (const { side, points } of trips) {
			const end = Math.min(toSample, points.length - 1);
			let previous = pointAt(points, fromSample);

			for (let sample = fromSample; previous && sample < end; sample += CURVE_STEP) {
				const next = pointAt(points, Math.min(end, sample + CURVE_STEP));
				if (!next) break;
				this.addLine(side, toCanvas(previous, fit), toCanvas(next, fit));
				previous = next;
			}
		}
	}

	/** Adds a straight line: one unit of light for each pixel of its length. */
	private addLine(side: Side, [startX, startY]: Point, [endX, endY]: Point) {
		const length = Math.hypot(endX - startX, endY - startY);
		if (length < 0.02) return;

		const layer = this.layers[side];
		const stepCount = Math.ceil(length * 1.5);
		const amount = length / stepCount;

		for (let step = 0; step < stepCount; step++) {
			const x = startX + ((endX - startX) * step) / stepCount;
			const y = startY + ((endY - startY) * step) / stepCount;
			const column = Math.floor(x);
			const row = Math.floor(y);
			if (column < 0 || row < 0 || column >= this.width - 1 || row >= this.height - 1) continue;

			// Share the light between the four nearest pixels, which keeps the line smooth.
			const right = x - column;
			const below = y - row;
			const index = row * this.width + column;
			layer[index] += (1 - right) * (1 - below) * amount;
			layer[index + 1] += right * (1 - below) * amount;
			layer[index + this.width] += (1 - right) * below * amount;
			layer[index + this.width + 1] += right * below * amount;
		}
	}

	/** Makes the lines wider and softer. Large pictures need it: there, one pixel is as thin as a hair. */
	blur(sigma: number) {
		if (sigma < 0.3) return;

		const kernel = gaussianKernel(sigma);
		for (const layer of Object.values(this.layers)) {
			blurRows(layer, this.width, this.height, kernel);
			blurColumns(layer, this.width, this.height, kernel);
		}
	}

	/** The light on the busiest routes inside the box. */
	busiest(box: Box): FullLight {
		return {
			CT: this.busiestIn(this.layers.CT, box),
			T: this.busiestIn(this.layers.T, box),
		};
	}

	private busiestIn(layer: Float32Array, box: Box): number {
		// In a large box, about two million pixels are enough to go by.
		const step = Math.max(1, Math.floor(Math.sqrt((box.width * box.height) / 2_000_000)));
		const startX = Math.max(0, Math.floor(box.x));
		const startY = Math.max(0, Math.floor(box.y));
		const endX = Math.min(this.width, box.x + box.width);
		const endY = Math.min(this.height, box.y + box.height);

		const lit: number[] = [];
		for (let y = startY; y < endY; y += step) {
			for (let x = startX; x < endX; x += step) {
				const amount = layer[y * this.width + x];
				if (amount > 0.05) lit.push(amount);
			}
		}
		if (lit.length === 0) return 1;

		// Skip the brightest 1.5%: a few spots where routes cross would leave the rest of the map dark.
		const sorted = Float64Array.from(lit).sort();
		return sorted[Math.floor((sorted.length - 1) * 0.985)];
	}

	/** Turns the light inside the box into colours on the canvas. */
	paint(canvas: Canvas, box: Box, fullLight: FullLight, strength: number) {
		const startX = Math.max(0, Math.floor(box.x));
		const startY = Math.max(0, Math.floor(box.y));
		const endX = Math.min(this.width, Math.ceil(box.x + box.width));
		const endY = Math.min(this.height, Math.ceil(box.y + box.height));

		for (let y = startY; y < endY; y++) {
			for (let x = startX; x < endX; x++) {
				const index = y * this.width + x;
				const ct = brightness(this.layers.CT[index], fullLight.CT) * strength;
				const t = brightness(this.layers.T[index], fullLight.T) * strength;

				for (let channel = 0; channel < 3; channel++) {
					const color = BACKGROUND[channel] + ct * SIDE_COLORS.CT[channel] + t * SIDE_COLORS.T[channel];
					canvas.pixels[index * 3 + channel] = Math.min(255, color);
				}
			}
		}
	}
}

/** The square root lifts the quiet routes, so they still show beside the busy ones. */
function brightness(amount: number, fullLight: number): number {
	return Math.min(1.25, Math.sqrt(amount / fullLight));
}

/** The weights of a Gaussian blur, from one edge to the other. They add up to 1. */
function gaussianKernel(sigma: number): Float32Array {
	const radius = Math.ceil(sigma * 2.5);
	const kernel = new Float32Array(radius * 2 + 1);
	for (let i = 0; i < kernel.length; i++) {
		kernel[i] = Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma));
	}

	const sum = kernel.reduce((total, weight) => total + weight, 0);
	return kernel.map((weight) => weight / sum);
}

function blurRows(layer: Float32Array, width: number, height: number, kernel: Float32Array) {
	const radius = (kernel.length - 1) / 2;
	const blurred = new Float32Array(width);

	for (let y = 0; y < height; y++) {
		blurred.fill(0);
		for (let x = 0; x < width; x++) {
			const amount = layer[y * width + x];
			if (amount === 0) continue;

			const from = Math.max(-radius, -x);
			const to = Math.min(radius, width - 1 - x);
			for (let i = from; i <= to; i++) {
				blurred[x + i] += amount * kernel[i + radius];
			}
		}
		layer.set(blurred, y * width);
	}
}

/**
 * Works a whole row at a time, which is much faster than going down each column.
 * The result is written back into the layer, so the original rows that are still needed
 * are kept in `originals`, where a new row takes the place of the oldest.
 */
function blurColumns(layer: Float32Array, width: number, height: number, kernel: Float32Array) {
	const radius = (kernel.length - 1) / 2;
	const blurred = new Float32Array(width);
	const originals = Array.from({ length: kernel.length }, () => new Float32Array(width));

	const keepOriginal = (y: number) => {
		if (y < height) originals[y % originals.length].set(layer.subarray(y * width, (y + 1) * width));
	};
	for (let y = 0; y < radius; y++) keepOriginal(y);

	for (let y = 0; y < height; y++) {
		keepOriginal(y + radius);

		blurred.fill(0);
		const from = Math.max(-radius, -y);
		const to = Math.min(radius, height - 1 - y);
		for (let i = from; i <= to; i++) {
			const original = originals[(y + i) % originals.length];
			const weight = kernel[i + radius];
			for (let x = 0; x < width; x++) {
				blurred[x] += original[x] * weight;
			}
		}
		layer.set(blurred, y * width);
	}
}
