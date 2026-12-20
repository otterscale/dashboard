import { describe, expect, it } from 'vitest';

import { parseMajorMinor } from './platform-version';

describe('parseMajorMinor', () => {
	it('reads a release version code', () => {
		expect(parseMajorMinor('SXMR0106')).toEqual({ major: 1, minor: 6 });
		expect(parseMajorMinor('SXMR0210')).toEqual({ major: 2, minor: 10 });
	});

	it('reads a release version code with an update number', () => {
		expect(parseMajorMinor('SXMR0106.1')).toEqual({ major: 1, minor: 6 });
		expect(parseMajorMinor('SXMR0106.12')).toEqual({ major: 1, minor: 6 });
		expect(parseMajorMinor('SXMR0106T1')).toEqual({ major: 1, minor: 6 });
		expect(parseMajorMinor('SXMR0106.1-0003')).toEqual({ major: 1, minor: 6 });
	});

	it('reads semver-like versions', () => {
		expect(parseMajorMinor('1.6')).toEqual({ major: 1, minor: 6 });
		expect(parseMajorMinor('v1.6.5')).toEqual({ major: 1, minor: 6 });
		expect(parseMajorMinor('1.5.0+SXMR0105')).toEqual({ major: 1, minor: 5 });
		expect(parseMajorMinor('v1.6.5 / v1.6.5')).toEqual({ major: 1, minor: 6 });
	});

	it('returns null when there is no version', () => {
		expect(parseMajorMinor(undefined)).toBeNull();
		expect(parseMajorMinor('')).toBeNull();
		expect(parseMajorMinor('latest')).toBeNull();
	});
});
