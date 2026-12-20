import { describe, expect, it } from 'vitest';

import { describeFeatures } from './features';

describe('describeFeatures', () => {
	it('describes each combination of the two flags', () => {
		expect(describeFeatures(false, false).label).toBe('Baseline');
		expect(describeFeatures(false, true).label).toBe('Precise prefix cache routing');
		expect(describeFeatures(true, false).label).toBe('KV cache offload');
		expect(describeFeatures(true, true).label).toBe(
			'KV cache offload and precise prefix cache routing'
		);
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
