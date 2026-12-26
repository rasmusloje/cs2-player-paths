/** Reads and checks the options on the command line. The README lists them all. */
import { parseArgs } from "node:util";
import type { Side } from "./colors.ts";

/** The text on a picture. full: the map, its numbers and the event. name: only the map's name. */
export type TextLevel = "full" | "name" | "none";

export type Format = "wallpaper" | "ultrawide" | "phone" | "film";

const FORMATS: Record<Format, { width: number; height: number; text: TextLevel }> = {
	wallpaper: { width: 3840, height: 2160, text: "none" },
	ultrawide: { width: 5120, height: 2160, text: "none" },
	phone: { width: 1440, height: 3120, text: "none" },
	film: { width: 1080, height: 1200, text: "full" },
};

export interface Options {
	format: Format;
	width: number;
	height: number;
	text: TextLevel;
	/** One map, or null for all of them. */
	map: string | null;
	/** All the maps in one picture. */
	together: boolean;
	/** Only this side, or null for both. */
	side: Side | null;
	/** How much of each round to draw. Infinity: until death or the end of the round. */
	seconds: number;
	/** Also show where everyone stood at the last second drawn. */
	dots: boolean;
	outputFolder: string;
}

/** Throws an error that says what is wrong when an option can't be used. */
export function readOptions(args: string[]): Options {
	const { values } = parseArgs({
		args,
		options: {
			as: { type: "string", default: "wallpaper" },
			map: { type: "string" },
			together: { type: "boolean", default: false },
			text: { type: "string" },
			side: { type: "string" },
			seconds: { type: "string", default: "20" },
			dots: { type: "boolean", default: false },
			size: { type: "string" },
			out: { type: "string", default: "out" },
		},
	});

	const format = oneOf("--as", values.as, ["wallpaper", "ultrawide", "phone", "film"]);
	const defaults = FORMATS[format];
	const { width, height } = values.size ? parseSize(values.size) : defaults;

	const options: Options = {
		format,
		width,
		height,
		text: values.text ? oneOf("--text", values.text, ["full", "name", "none"]) : defaults.text,
		// "de_dust2" is the game's own name for "dust2".
		map: values.map ? values.map.toLowerCase().replace(/^de_/, "") : null,
		together: values.together,
		side: values.side ? oneOf<Side>("--side", values.side, ["CT", "T"]) : null,
		seconds: parseSeconds(values.seconds),
		dots: values.dots,
		outputFolder: values.out,
	};

	if (options.together && options.map) {
		throw new Error("--together draws all the maps, so it does not work with --map");
	}
	if (format === "film") checkFilm(options);
	return options;
}

function checkFilm({ together, seconds, width, height }: Options) {
	if (together) throw new Error("--together does not work with --as=film");
	if (seconds === Infinity) throw new Error("a film needs a number of --seconds");
	if (width % 2 !== 0 || height % 2 !== 0) throw new Error("a film needs an even width and height");
}

function oneOf<T extends string>(option: string, value: string, allowed: T[]): T {
	const match = allowed.find((choice) => choice === value);
	if (!match) throw new Error(`${option} can be ${allowed.join(", ")}, not "${value}"`);
	return match;
}

function parseSize(value: string) {
	const match = value.match(/^(\d+)x(\d+)$/);
	if (!match) throw new Error(`--size is a width and a height, such as 2560x1440, not "${value}"`);
	return { width: Number(match[1]), height: Number(match[2]) };
}

function parseSeconds(value: string): number {
	if (value === "all") return Infinity;
	const seconds = Number(value);
	if (!(seconds > 0)) throw new Error(`--seconds is a number or "all", not "${value}"`);
	return seconds;
}
