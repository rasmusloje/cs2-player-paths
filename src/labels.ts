/** The text on the pictures, written as SVG. */

export const EVENT = "PGL Major Singapore 2026";

// Bahnschrift comes with Windows. Other systems fall back to a sans-serif.
const FONT = "Bahnschrift, sans-serif";
const TEXT_COLOR = "#fafafa";

interface TextStyle {
	size: number;
	bold?: boolean;
	opacity?: number;
	/** Put the end of the text at x, not the start. */
	alignRight?: boolean;
}

/** One line of text. `y` is the line the letters stand on. */
export function textLine(x: number, y: number, text: string, style: TextStyle): string {
	const attributes = [
		`x="${x}"`,
		`y="${y}"`,
		`font-size="${style.size}"`,
		`font-weight="${style.bold ? 700 : 400}"`,
		`opacity="${style.opacity ?? 1}"`,
		`text-anchor="${style.alignRight ? "end" : "start"}"`,
	];
	return `<text ${attributes.join(" ")}>${text}</text>`;
}

/** A transparent picture with the given SVG elements on it. */
export function svgLayer(width: number, height: number, elements: string[]): Buffer {
	return Buffer.from(`
		<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
			<g font-family="${FONT}" fill="${TEXT_COLOR}">${elements.join("")}</g>
		</svg>
	`.trim());
}

/** "dust2" becomes "Dust2". */
export function mapTitle(name: string): string {
	return name[0].toUpperCase() + name.slice(1);
}

/** "938 rounds, 9,380 trips" */
export function countsText(roundCount: number, tripCount: number): string {
	return `${formatNumber(roundCount)} rounds, ${formatNumber(tripCount)} trips`;
}

function formatNumber(value: number): string {
	return value.toLocaleString("en-US");
}
