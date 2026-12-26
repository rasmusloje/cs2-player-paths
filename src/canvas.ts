/** The picture itself: three bytes (red, green, blue) for each pixel, row by row. */
import { BACKGROUND, SIDE_COLORS } from "./colors.ts";
import type { Trip } from "./data.ts";
import { pointAt, toCanvas, type Fit } from "./geometry.ts";

export interface Canvas {
	width: number;
	height: number;
	pixels: Uint8Array;
}

export function blankCanvas(width: number, height: number): Canvas {
	const pixels = new Uint8Array(width * height * 3);
	for (let i = 0; i < pixels.length; i++) {
		pixels[i] = BACKGROUND[i % 3];
	}
	return { width, height, pixels };
}

/** Draws a soft dot where each player is at the given sample. Trips that have ended get none. */
export function paintDots(canvas: Canvas, trips: readonly Trip[], fit: Fit, sample: number, radius: number) {
	const { width, height, pixels } = canvas;
	const reach = Math.ceil(radius);

	for (const { side, points } of trips) {
		const point = pointAt(points, sample);
		if (!point) continue;

		const [centerX, centerY] = toCanvas(point, fit);
		// Lighter than the side's colour, so the dot stands out from its own trail.
		const color = SIDE_COLORS[side].map((channel) => channel * 0.45 + 140);

		for (let y = Math.floor(centerY) - reach; y <= Math.floor(centerY) + reach + 1; y++) {
			for (let x = Math.floor(centerX) - reach; x <= Math.floor(centerX) + reach + 1; x++) {
				if (x < 0 || y < 0 || x >= width || y >= height) continue;

				// Solid in the middle, fading out over the last pixel.
				const distance = Math.hypot(x - centerX, y - centerY);
				const opacity = 0.8 * Math.max(0, Math.min(1, radius + 0.5 - distance));
				if (opacity === 0) continue;

				const offset = (y * width + x) * 3;
				for (let channel = 0; channel < 3; channel++) {
					pixels[offset + channel] = pixels[offset + channel] * (1 - opacity) + color[channel] * opacity;
				}
			}
		}
	}
}

/** Lays an image with transparency (four bytes per pixel) of the same size over the canvas. */
export function paintOverlay(canvas: Canvas, overlay: Uint8Array) {
	const { width, height, pixels } = canvas;

	for (let i = 0; i < width * height; i++) {
		const opacity = overlay[i * 4 + 3] / 255;
		if (opacity === 0) continue;

		for (let channel = 0; channel < 3; channel++) {
			const below = pixels[i * 3 + channel];
			const above = overlay[i * 4 + channel];
			pixels[i * 3 + channel] = below * (1 - opacity) + above * opacity;
		}
	}
}
