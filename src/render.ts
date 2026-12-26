/**
 * Draws every player's path in every round on top of each other.
 *
 *   npx tsx src/render.ts --map=dust2 --as=phone
 *
 * The README lists all the options. This file runs the show:
 *
 *   options.ts   reads the command line
 *   data.ts      reads the positions in data/
 *   picture.ts   draws a still picture
 *   film.ts      draws an MP4 and a GIF
 *
 * Both draw with light.ts (the paths), canvas.ts (the pixels), geometry.ts (what goes where),
 * labels.ts (the text) and colors.ts.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { listMaps, readMap, type MapData } from "./data.ts";
import { renderFilm } from "./film.ts";
import { countsText, mapTitle } from "./labels.ts";
import { readOptions, type Options } from "./options.ts";
import { renderPicture } from "./picture.ts";

async function main() {
	const options = readOptions(process.argv.slice(2));
	const maps = await readMaps(options);
	for (const map of maps) {
		console.log(`${mapTitle(map.name)}: ${countsText(map.roundCount, map.trips.length)}`);
	}

	await mkdir(options.outputFolder, { recursive: true });

	if (options.together) {
		await renderPicture(maps, options, `${outputPath("all-maps", options)}.png`);
		return;
	}
	for (const map of maps) {
		const path = outputPath(map.name, options);
		if (options.format === "film") await renderFilm(map, options, path);
		else await renderPicture([map], options, `${path}.png`);
	}
}

/** The chosen map, or all of them with the most played first. */
async function readMaps(options: Options): Promise<MapData[]> {
	const available = await listMaps();
	if (options.map && !available.includes(options.map)) {
		throw new Error(`there is no map "${options.map}"; choose from ${available.join(", ")}`);
	}

	const maps: MapData[] = [];
	for (const name of options.map ? [options.map] : available) {
		maps.push(await readMap(name, options.side));
	}
	return maps.sort((a, b) => b.trips.length - a.trips.length);
}

/** Such as "out/dust2-ct-phone-no-text", without the file type. */
function outputPath(name: string, { side, format, text, outputFolder }: Options): string {
	const textPart = { full: "text", name: "name", none: "no-text" }[text];
	const parts = side ? [name, side.toLowerCase(), format, textPart] : [name, format, textPart];
	return join(outputFolder, parts.join("-"));
}

main().catch((error: Error) => {
	console.error(`Error: ${error.message}`);
	process.exitCode = 1;
});
