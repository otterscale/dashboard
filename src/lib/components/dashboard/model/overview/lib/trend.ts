import { displayName } from './models';

/** One model's range result: its key and its finite points. */
export type ModelRange = { key: string; points: { time: number; value: number }[] };

export type TrendLine = { key: string; label: string; color: string };
export type TrendRow = { date: Date } & Record<string, number | Date | null>;

/** Every model that has a series in any of the results, once. */
export function rangeKeys(...results: (ModelRange[] | undefined)[]): string[] {
	return [...new Set(results.flatMap((r) => (r ?? []).map((x) => x.key)))];
}

/** Bucket lengths a sparkline may use, in seconds: whole minutes, hours or a day. */
const SPARK_BUCKETS = [120, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400];
/** A sparkline draws at most this many points, whatever the window. */
export const SPARK_POINTS = 60;

/** The shortest bucket that keeps the window to `SPARK_POINTS` points or fewer, in ms. */
export function sparkBucketMs(startMs: number, endMs: number): number {
	const seconds = (endMs - startMs) / 1000;
	const size = SPARK_BUCKETS.find((b) => seconds / b <= SPARK_POINTS);
	return (size ?? Math.ceil(seconds / SPARK_POINTS / 86_400) * 86_400) * 1000;
}

/** One sparkline point: the bucket it covers and its mean; NaN when no sample fell in it. */
export type SparkPoint = { start: number; end: number; value: number };

/**
 * One sparkline per model over the selected window: the model's series added up at each time
 * (several model names under one service), then averaged into buckets that start on a whole
 * bucket in local time (`offsetMs` is local minus UTC). The first and last bucket are clipped to
 * the window.
 */
export function sparkSeries(
	ranges: ModelRange[],
	startMs: number,
	endMs: number,
	offsetMs = -new Date(startMs).getTimezoneOffset() * 60_000
): Map<string, SparkPoint[]> {
	const size = sparkBucketMs(startMs, endMs);
	const first = Math.floor((startMs + offsetMs) / size) * size - offsetMs;
	const count = Math.max(1, Math.ceil((endMs - first) / size));

	const summed = new Map<string, Map<number, number>>();
	for (const r of ranges) {
		const at = summed.get(r.key) ?? new Map<number, number>();
		for (const p of r.points) at.set(p.time, (at.get(p.time) ?? 0) + p.value);
		summed.set(r.key, at);
	}

	const out = new Map<string, SparkPoint[]>();
	for (const [key, at] of summed) {
		const total = new Array<number>(count).fill(0);
		const n = new Array<number>(count).fill(0);
		for (const [time, value] of at) {
			const i = Math.floor((time - first) / size);
			if (i < 0 || i >= count) continue;
			total[i] += value;
			n[i] += 1;
		}
		out.set(
			key,
			total.map((sum, i) => ({
				start: Math.max(startMs, first + i * size),
				end: Math.min(endMs, first + (i + 1) * size),
				value: n[i] ? sum / n[i] : NaN
			}))
		);
	}
	return out;
}

/**
 * One line per coloured model, in the order of the colour map; models without a colour are not
 * drawn. A model's several series (model names under one service) add up or take the worst.
 * Chart keys are plain (`s0`…) because model keys hold a slash, which a CSS variable name cannot.
 */
export function trendLines(
	ranges: ModelRange[],
	colors: Map<string, string>,
	combine: 'sum' | 'max'
): { series: TrendLine[]; points: TrendRow[] } {
	const byLine = new Map<string, Map<number, number>>();
	for (const r of ranges) {
		if (!colors.has(r.key)) continue;
		const at = byLine.get(r.key) ?? new Map<number, number>();
		for (const p of r.points) {
			const prev = at.get(p.time);
			at.set(
				p.time,
				prev === undefined ? p.value : combine === 'sum' ? prev + p.value : Math.max(prev, p.value)
			);
		}
		byLine.set(r.key, at);
	}
	const order = [...colors.keys()].filter((k) => byLine.has(k));
	const series = order.map((key, i) => ({
		key: `s${i}`,
		label: displayName(key),
		color: colors.get(key)!
	}));
	const times = [...new Set(order.flatMap((key) => [...byLine.get(key)!.keys()]))].sort(
		(a, b) => a - b
	);
	const points = times.map((t) => {
		const point: TrendRow = { date: new Date(t) };
		order.forEach((key, i) => (point[`s${i}`] = byLine.get(key)!.get(t) ?? null));
		return point;
	});
	return { series, points };
}
