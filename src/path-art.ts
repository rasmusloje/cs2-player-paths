/**
 * Players' paths drawn as light: every trip in every round on top of each other,
 * CTs in blue and Ts in yellow, with no map image behind. Pure drawing;
 * render.ts reads the data and writes the files.
 */

/** One player in one round: game units with y pointing down, two samples a second from the end of freeze time. */
export interface Trip {
	side: 0 | 1; // 0 CT, 1 T
	points: Array<[x: number, y: number]>;
}

export type Rgb = [number, number, number];
export interface Box { x: number; y: number; w: number; h: number }
export interface Bounds { x0: number; y0: number; x1: number; y1: number }
/** Game units to canvas pixels: x * k + ox, y * k + oy. */
export interface Fit { k: number; ox: number; oy: number }

export const BACKGROUND: Rgb = [15, 15, 19];
export const SIDE_COLORS: [Rgb, Rgb] = [[56, 189, 248], [251, 191, 36]];
export const SAMPLES_PER_SECOND = 2;

/** The area the trips cover, without the few stray samples outside the map. */
export function tripBounds(trips: readonly Trip[], samples: number): Bounds {
	const xs: number[] = [], ys: number[] = [];
	for (const { points } of trips) {
		for (let i = 0; i < Math.min(points.length, samples); i++) {
			xs.push(points[i][0]);
			ys.push(points[i][1]);
		}
	}
	if (!xs.length) throw new Error("no positions to draw");
	const x = Float64Array.from(xs).sort(), y = Float64Array.from(ys).sort();
	const at = (a: Float64Array, q: number) => a[Math.round((a.length - 1) * q)];
	return { x0: at(x, 0.0003), x1: at(x, 0.9997), y0: at(y, 0.0003), y1: at(y, 0.9997) };
}

/** The largest size at which the bounds fit the box, centred in it. */
export function fitBounds(b: Bounds, box: Box): Fit {
	const w = Math.max(1, b.x1 - b.x0), h = Math.max(1, b.y1 - b.y0);
	const k = Math.min(box.w / w, box.h / h);
	return { k, ox: box.x + (box.w - w * k) / 2 - b.x0 * k, oy: box.y + (box.h - h * k) / 2 - b.y0 * k };
}

/** Where a trip is at sample `t` (fractional), on a curve through its samples; null once it has ended. */
export function pointAt(points: Trip["points"], t: number): [number, number] | null {
	const last = points.length - 1;
	if (t < 0 || t > last || last < 0) return null;
	const i = Math.min(Math.floor(t), Math.max(0, last - 1)), f = t - i;
	if (f === 0) return points[i];
	const p1 = points[i], p2 = points[i + 1];
	const p0 = points[i - 1] ?? p1, p3 = points[i + 2] ?? p2;
	// Catmull-Rom at half tension: a full one swings wide where a player turns on the spot.
	const curve = (a: number, b: number, c: number, d: number) => {
		const m1 = (c - a) / 4, m2 = (d - b) / 4, f2 = f * f, f3 = f2 * f;
		return (2 * f3 - 3 * f2 + 1) * b + (f3 - 2 * f2 + f) * m1 + (3 * f2 - 2 * f3) * c + (f3 - f2) * m2;
	};
	return [curve(p0[0], p1[0], p2[0], p3[0]), curve(p0[1], p1[1], p2[1], p3[1])];
}

/** Light per pixel, one layer per side. */
export class Light {
	readonly layers: [Float32Array, Float32Array];
	constructor(readonly width: number, readonly height: number) {
		this.layers = [new Float32Array(width * height), new Float32Array(width * height)];
	}

	/** One unit of light per pixel of length, shared between the four nearest pixels. */
	line(side: 0 | 1, x0: number, y0: number, x1: number, y1: number) {
		const d = Math.hypot(x1 - x0, y1 - y0);
		if (d < 0.02) return;
		const n = Math.ceil(d * 1.5), w = d / n, a = this.layers[side], W = this.width;
		for (let i = 0; i < n; i++) {
			const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
			const X = Math.floor(x), Y = Math.floor(y);
			if (X < 0 || Y < 0 || X >= W - 1 || Y >= this.height - 1) continue;
			const fx = x - X, fy = y - Y, o = Y * W + X;
			a[o] += (1 - fx) * (1 - fy) * w;
			a[o + 1] += fx * (1 - fy) * w;
			a[o + W] += (1 - fx) * fy * w;
			a[o + W + 1] += fx * fy * w;
		}
	}

	/** The part of every trip between two times, in samples. */
	trips(trips: readonly Trip[], fit: Fit, from: number, to: number, step = 0.25) {
		for (const { side, points } of trips) {
			const end = Math.min(to, points.length - 1);
			let a = pointAt(points, from);
			for (let t = from; a && t < end; t += step) {
				const b = pointAt(points, Math.min(end, t + step));
				if (!b) break;
				this.line(side, a[0] * fit.k + fit.ox, a[1] * fit.k + fit.oy, b[0] * fit.k + fit.ox, b[1] * fit.k + fit.oy);
				a = b;
			}
		}
	}

	/** Gaussian blur: the width of a line at print size, where one pixel is a hair. */
	blur(sigma: number) {
		if (sigma < 0.3) return;
		const r = Math.ceil(sigma * 2.5), W = this.width, H = this.height;
		const kernel = Float32Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
		const sum = kernel.reduce((s, v) => s + v, 0);
		kernel.forEach((v, i) => (kernel[i] = v / sum));
		for (const a of this.layers) {
			const row = new Float32Array(W);
			for (let y = 0; y < H; y++) {
				row.fill(0);
				for (let x = 0; x < W; x++) {
					const v = a[y * W + x];
					if (v) for (let i = Math.max(-r, -x); i <= Math.min(r, W - 1 - x); i++) row[x + i] += v * kernel[i + r];
				}
				a.set(row, y * W);
			}
			// Columns, a row at a time over a ring of the rows still needed.
			const ring = Array.from({ length: r * 2 + 1 }, () => new Float32Array(W));
			for (let y = 0; y < Math.min(H, r); y++) ring[y].set(a.subarray(y * W, (y + 1) * W));
			for (let y = 0; y < H; y++) {
				const next = ring[(y + r) % ring.length];
				if (y + r < H) next.set(a.subarray((y + r) * W, (y + r + 1) * W));
				row.fill(0);
				for (let i = Math.max(-r, -y); i <= Math.min(r, H - 1 - y); i++) {
					const src = ring[(y + i) % ring.length], k = kernel[i + r];
					for (let x = 0; x < W; x++) row[x] += src[x] * k;
				}
				a.set(row, y * W);
			}
		}
	}

	/** The light each side's busiest routes give: full colour. Taken from the lit pixels in the box. */
	reference(box: Box): [number, number] {
		const ref = this.layers.map((a) => {
			const lit: number[] = [];
			// Every pixel of a large canvas is far more than the percentile needs.
			const step = Math.max(1, Math.floor(Math.sqrt((box.w * box.h) / 2_000_000)));
			for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(this.height, box.y + box.h); y += step) {
				for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(this.width, box.x + box.w); x += step) {
					const v = a[y * this.width + x];
					if (v > 0.05) lit.push(v);
				}
			}
			const s = Float64Array.from(lit).sort();
			return s.length ? s[Math.floor((s.length - 1) * 0.985)] : 1;
		});
		return [ref[0], ref[1]];
	}

	/** Paint the box into an RGB buffer of the canvas's size. Square root, so quiet routes still show. */
	paint(out: Uint8Array, box: Box, ref: [number, number], strength = 0.85) {
		const [ct, t] = this.layers, W = this.width;
		for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(this.height, Math.ceil(box.y + box.h)); y++) {
			for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(W, Math.ceil(box.x + box.w)); x++) {
				const i = y * W + x;
				const a = ct[i] ? Math.min(1.25, Math.sqrt(ct[i] / ref[0])) * strength : 0;
				const b = t[i] ? Math.min(1.25, Math.sqrt(t[i] / ref[1])) * strength : 0;
				for (let j = 0; j < 3; j++) {
					out[i * 3 + j] = Math.min(255, BACKGROUND[j] + a * SIDE_COLORS[0][j] + b * SIDE_COLORS[1][j]);
				}
			}
		}
	}
}

/** Every trip still going at `t` as a soft dot of the given radius, lighter than its trail. */
export function paintDots(out: Uint8Array, width: number, height: number, trips: readonly Trip[], fit: Fit, t: number, radius: number) {
	const r = Math.ceil(radius);
	for (const { side, points } of trips) {
		const p = pointAt(points, t);
		if (!p) continue;
		const cx = p[0] * fit.k + fit.ox, cy = p[1] * fit.k + fit.oy;
		for (let y = Math.floor(cy) - r; y <= Math.floor(cy) + r + 1; y++) {
			for (let x = Math.floor(cx) - r; x <= Math.floor(cx) + r + 1; x++) {
				if (x < 0 || y < 0 || x >= width || y >= height) continue;
				const alpha = 0.8 * Math.max(0, Math.min(1, radius + 0.5 - Math.hypot(x - cx, y - cy)));
				if (!alpha) continue;
				const o = (y * width + x) * 3;
				for (let j = 0; j < 3; j++) out[o + j] = out[o + j] * (1 - alpha) + (SIDE_COLORS[side][j] * 0.45 + 140) * alpha;
			}
		}
	}
}

export function blankCanvas(width: number, height: number): Uint8Array {
	const out = new Uint8Array(width * height * 3);
	for (let i = 0; i < out.length; i++) out[i] = BACKGROUND[i % 3];
	return out;
}

/** Boxes for several maps on one canvas: rows as even as possible, the longer ones in the middle. */
export function gridBoxes(count: number, area: Box, gap: number): Box[] {
	let rows = 1;
	let best = 0;
	for (let r = 1; r <= count; r++) {
		const size = Math.min((area.w - gap * (Math.ceil(count / r) - 1)) / Math.ceil(count / r), (area.h - gap * (r - 1)) / r);
		if (size > best) [best, rows] = [size, r];
	}
	const base = Math.floor(count / rows), extra = count % rows, first = Math.floor((rows - extra) / 2);
	const boxes: Box[] = [];
	const h = (area.h - gap * (rows - 1)) / rows, cols = base + (extra ? 1 : 0), w = (area.w - gap * (cols - 1)) / cols;
	for (let r = 0; r < rows; r++) {
		const n = base + (r >= first && r < first + extra ? 1 : 0);
		const left = area.x + (area.w - n * w - (n - 1) * gap) / 2;
		for (let c = 0; c < n; c++) boxes.push({ x: left + c * (w + gap), y: area.y + r * (h + gap), w, h });
	}
	return boxes;
}
