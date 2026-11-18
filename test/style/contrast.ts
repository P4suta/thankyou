export type Rgba = {
	readonly r: number;
	readonly g: number;
	readonly b: number;
	readonly a: number;
};

const CHANNEL_MAX = 255;
const HEX_RADIX = 16;
const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/u;
const RGB_COLOR =
	/^rgb\((\d{1,3}) (\d{1,3}) (\d{1,3})(?: \/ (0|1|0?\.\d+))?\)$/u;

/** Reads the two notations the style sheet's tokens use: `#rrggbb` and `rgb(r g b / a)`. */
export function parseColor(text: string): Rgba | null {
	const hex = HEX_COLOR.exec(text);
	if (hex !== null) {
		const [, r = "", g = "", b = ""] = hex;
		return {
			r: Number.parseInt(r, HEX_RADIX),
			g: Number.parseInt(g, HEX_RADIX),
			b: Number.parseInt(b, HEX_RADIX),
			a: 1,
		};
	}
	const rgb = RGB_COLOR.exec(text);
	if (rgb === null) {
		return null;
	}
	const [, r = "", g = "", b = "", a = "1"] = rgb;
	const color = { r: Number(r), g: Number(g), b: Number(b), a: Number(a) };
	return [color.r, color.g, color.b].every((channel) => channel <= CHANNEL_MAX)
		? color
		: null;
}

/** What the eye sees when a translucent color lies over an opaque one. */
export function over(top: Rgba, bottom: Rgba): Rgba {
	const mix = (upper: number, lower: number) =>
		upper * top.a + lower * (1 - top.a);
	return {
		r: mix(top.r, bottom.r),
		g: mix(top.g, bottom.g),
		b: mix(top.b, bottom.b),
		a: 1,
	};
}

const LINEAR_LIMIT = 0.039_28;
const LINEAR_DIVISOR = 12.92;
const GAMMA_OFFSET = 0.055;
const GAMMA_DIVISOR = 1.055;
const GAMMA = 2.4;
const RED_WEIGHT = 0.2126;
const GREEN_WEIGHT = 0.7152;
const BLUE_WEIGHT = 0.0722;
const FLARE = 0.05;

/** Relative luminance as WCAG 2.2 defines it for sRGB. */
function luminance(color: Rgba): number {
	const linear = (channel: number) => {
		const value = channel / CHANNEL_MAX;
		return value <= LINEAR_LIMIT
			? value / LINEAR_DIVISOR
			: ((value + GAMMA_OFFSET) / GAMMA_DIVISOR) ** GAMMA;
	};
	return (
		RED_WEIGHT * linear(color.r) +
		GREEN_WEIGHT * linear(color.g) +
		BLUE_WEIGHT * linear(color.b)
	);
}

/** The contrast ratio of two opaque colors, from 1 to 21. */
export function contrast(first: Rgba, second: Rgba): number {
	const [lighter, darker] = [luminance(first), luminance(second)].sort(
		(a, b) => b - a,
	);
	return ((lighter ?? 0) + FLARE) / ((darker ?? 0) + FLARE);
}
