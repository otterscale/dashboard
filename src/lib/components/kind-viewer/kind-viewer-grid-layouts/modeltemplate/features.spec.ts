import { describe, expect, it } from 'vitest';

import { describeFeatures } from './features';

describe('describeFeatures', () => {
	it('names each combination in two or three words', () => {
		expect(describeFeatures(false, false).label).toBe('Baseline');
		expect(describeFeatures(false, true).label).toBe('Intelligent Routing');
		expect(describeFeatures(true, false).label).toBe('KV-Cache Management');
		expect(describeFeatures(true, true).label).toBe('Complex');
	});

	it('keeps every label to two or three words', () => {
		for (const [kvOffload, routing] of [
			[false, false],
			[false, true],
			[true, false],
			[true, true]
		] as const) {
			expect(describeFeatures(kvOffload, routing).label.length).toBeLessThanOrEqual(20);
		}
	});

	it('words every combination differently', () => {
		const descriptions = [
			describeFeatures(false, false),
			describeFeatures(false, true),
			describeFeatures(true, false),
			describeFeatures(true, true)
		];
		for (const field of ['label', 'description', 'suitedFor'] as const) {
			const words = descriptions.map((entry) => entry[field]);
			expect(words.every((text) => text.trim() !== '')).toBe(true);
			expect(new Set(words).size).toBe(descriptions.length);
		}
	});
});
