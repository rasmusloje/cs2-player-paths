export type Side = "CT" | "T";
export type Rgb = [red: number, green: number, blue: number];

export const BACKGROUND: Rgb = [15, 15, 19];

export const SIDE_COLORS: Record<Side, Rgb> = {
	CT: [56, 189, 248],
	T: [251, 191, 36],
};
