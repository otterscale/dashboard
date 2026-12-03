import { describe, expect, it } from 'vitest';

import { modelColors } from './models';
import { rangeKeys, sparkBucketMs, sparkSeries, trendLines } from './trend';

const range = (key: string, values: number[]) => ({
	key,
	points: values.map((value, i) => ({ time: i * 60_000, value }))
});

describe('trendLines', () => {
	it('keeps each model in its own colour whatever order the data arrives in', () => {
		const ranges = [range('n/b', [1, 2]), range('n/a', [3, 4])];
		const colors = modelColors(ranges.map((r) => r.key));
		const { series, points } = trendLines(ranges, colors, 'sum');
		expect(series).toEqual([
			{ key: 's0', label: 'a', color: 'var(--chart-6)' },
			{ key: 's1', label: 'b', color: 'var(--chart-7)' }
		]);
		expect(points[1]).toMatchObject({ s0: 4, s1: 2 });
	});

	it("draws only the coloured models, adding up or taking the worst of one model's series", () => {
		const ranges = [range('n/a', [1, 90]), range('n/a', [2, 95]), range('n/z', [7, 7])];
		const colors = modelColors(['n/a']);
		expect(trendLines(ranges, colors, 'sum').series).toHaveLength(1);
		expect(trendLines(ranges, colors, 'sum').points[0].s0).toBe(3);
		expect(trendLines(ranges, colors, 'max').points[1].s0).toBe(95);
	});

	it('lists each model with a series once', () => {
		expect(
			rangeKeys([range('n/a', [1])], undefined, [range('n/a', [2]), range('n/b', [1])])
		).toEqual(['n/a', 'n/b']);
	});

	it('names a standalone model by its model name', () => {
		const ranges = [range('n/standalone:bge-m3', [1])];
		const { series } = trendLines(ranges, modelColors(['n/standalone:bge-m3']), 'sum');
		expect(series[0].label).toBe('bge-m3');
	});
});

describe('sparkBucketMs', () => {
	const H = 3_600_000;
	it('keeps a window to 60 points on whole minutes, hours or days', () => {
		expect(sparkBucketMs(0, H)).toBe(120_000);
		expect(sparkBucketMs(0, 24 * H)).toBe(1800_000);
		expect(sparkBucketMs(0, 7 * 24 * H)).toBe(10_800_000);
		expect(sparkBucketMs(0, 30 * 24 * H)).toBe(43_200_000);
		expect(sparkBucketMs(0, 365 * 24 * H)).toBe(7 * 86_400_000);
	});
});

describe('sparkSeries', () => {
	const M = 60_000;
	it("adds one model's series together and averages each bucket over the window", () => {
		// One hour: 2-minute buckets, samples every minute.
		const a1 = { key: 'n/a', points: [0, 1, 2, 3].map((i) => ({ time: i * M, value: i })) };
		const a2 = { key: 'n/a', points: [0, 1, 2, 3].map((i) => ({ time: i * M, value: 10 })) };
		const s = sparkSeries([a1, a2], 0, 60 * M, 0).get('n/a')!;
		expect(s).toHaveLength(30);
		expect(s[0]).toEqual({ start: 0, end: 2 * M, value: 10.5 });
		expect(s[1].value).toBe(12.5);
		expect(s[2].value).toBeNaN();
	});

	it('starts buckets on a whole bucket in local time and clips the ends to the window', () => {
		const offset = 8 * 60 * M;
		const start = 5 * M; // 08:05 local
		const s = sparkSeries([{ key: 'n/a', points: [] }], start, start + 60 * M, offset).get('n/a')!;
		expect(s[0]).toMatchObject({ start, end: 6 * M });
		expect(s.at(-1)!.end).toBe(start + 60 * M);
	});
});
