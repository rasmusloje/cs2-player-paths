/** Reads the player positions in data/. */
import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { Side } from "./colors.ts";

const DATA_FOLDER = fileURLToPath(new URL("../data/", import.meta.url));

/** The files hold two positions per second for each player. */
export const SAMPLES_PER_SECOND = 2;

export type Point = [x: number, y: number];

/** One player in one round, from the end of freeze time until death or the end of the round. */
export interface Trip {
	side: Side;
	points: Point[];
}

export interface MapData {
	name: string;
	roundCount: number;
	trips: Trip[];
}

/** The maps there is a file for, such as "dust2". */
export async function listMaps(): Promise<string[]> {
	const files = await readdir(DATA_FOLDER);
	return files.filter((file) => file.endsWith(".csv")).map((file) => file.replace(".csv", ""));
}

/** Reads one map. With `onlySide`, the other side's trips are left out. */
export async function readMap(name: string, onlySide: Side | null): Promise<MapData> {
	const trips: Trip[] = [];
	const rounds = new Set<string>();

	const lines = createInterface({
		input: createReadStream(join(DATA_FOLDER, `${name}.csv`)),
		crlfDelay: Infinity,
	});

	let isHeader = true;
	for await (const line of lines) {
		if (isHeader) {
			isHeader = false;
			continue;
		}

		// A line is one player in one round.
		const [game, round, side, _player, path] = line.split(",");
		if (!path) continue;
		if (onlySide && side !== onlySide) continue;

		rounds.add(`${game}:${round}`);
		trips.push({ side: side as Side, points: parsePath(path) });
	}

	return { name, roundCount: rounds.size, trips };
}

/** Turns "x y z;x y z;…" into points. The height, z, is not used. */
function parsePath(path: string): Point[] {
	return path.split(";").map((position) => {
		const [x, y] = position.split(" ");
		// In the game y points up. In a picture it points down.
		return [Number(x), -Number(y)];
	});
}
