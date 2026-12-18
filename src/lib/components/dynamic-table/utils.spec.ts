import { describe, expect, it } from 'vitest';

import { formatWithBinarySuffix, getRatio, quantityToBytes, quantityToScalar } from './utils';

const MI = BigInt(2) ** BigInt(20);
const GI = BigInt(2) ** BigInt(30);

describe('quantityToScalar', () => {
	it('reads whole quantities as before', () => {
		expect(quantityToScalar('2400000')).toBe(2400000);
		expect(quantityToScalar('64Gi')).toBe(BigInt(64) * GI);
		expect(quantityToScalar('2k')).toBe(BigInt(2000));
		expect(quantityToScalar('500m')).toBe(0.5);
		expect(quantityToScalar('1.5')).toBe(1.5);
		expect(quantityToScalar('')).toBe(0);
	});

	it('reads a decimal number before a multiplying suffix', () => {
		expect(quantityToScalar('1.5Gi')).toBe(BigInt(1536) * MI);
		expect(quantityToScalar('0.5Ti')).toBe(BigInt(512) * GI);
		expect(quantityToScalar('.5Gi')).toBe(BigInt(512) * MI);
		expect(quantityToScalar('1.5G')).toBe(BigInt(1_500_000_000));
		expect(quantityToScalar('2.25k')).toBe(BigInt(2250));
	});

	it('rounds to a whole unit', () => {
		expect(quantityToScalar('0.1Ki')).toBe(BigInt(102));
		expect(quantityToScalar('0.7Ki')).toBe(BigInt(717));
		expect(quantityToScalar('4.03k')).toBe(BigInt(4030));
	});

	it('rejects what is not a quantity', () => {
		expect(() => quantityToScalar('abc')).toThrow();
		expect(() => quantityToScalar('1.5Qi')).toThrow();
		expect(() => quantityToScalar('1.2.3Gi')).toThrow();
	});
});

describe('quantityToBytes', () => {
	it('counts decimal quantities in bytes', () => {
		expect(quantityToBytes('1.5Gi')).toBe(BigInt(1536) * MI);
		expect(formatWithBinarySuffix(quantityToBytes('1.5Gi'))).toEqual({ value: 1.5, unit: 'Gi' });
		expect(quantityToBytes('0.5k', 'Mi')).toBe(BigInt(500) * MI);
	});

	// Kubernetes stores 64.1Gi as 68826850918400m, because it is not a whole number of bytes.
	it('rounds a fraction of a byte to a whole byte', () => {
		expect(quantityToBytes('68826850918400m')).toBe(BigInt(68_826_850_918));
		expect(quantityToBytes('64.1Gi')).toBe(quantityToBytes('68826850918400m'));
		expect(quantityToBytes('1500000u')).toBe(BigInt(2));
		expect(quantityToBytes('1500000000n')).toBe(BigInt(2));
		expect(quantityToBytes('1.5')).toBe(BigInt(2));
	});

	it('keeps a fraction of a base unit', () => {
		expect(quantityToBytes('1500m', 'Mi')).toBe(BigInt(1536) * BigInt(1024));
		expect(quantityToBytes('2400000', 'Mi')).toBe(BigInt(2400000) * MI);
		const { value, unit } = formatWithBinarySuffix(quantityToBytes('1100m', 'Mi'));
		expect(value).toBeCloseTo(1.1);
		expect(unit).toBe('Mi');
	});
});

describe('getRatio', () => {
	it('divides decimal discrete quantities', () => {
		expect(getRatio('1.5Gi', '3Gi', 'discrete')).toBe(0.5);
		expect(getRatio('768Mi', '1.5Gi', 'discrete')).toBe(0.5);
	});

	it('divides discrete quantities that hold a fraction of a byte', () => {
		expect(getRatio('34413425459200m', '68826850918400m', 'discrete')).toBe(0.5);
		expect(getRatio('0', '68826850918400m', 'discrete')).toBe(0);
		expect(getRatio('32Gi', '68826850918400m', 'discrete')).toBe(0.5);
		// Dividing after rounding each side to a whole unit would give 2 / 3.
		expect(getRatio('1500m', '3', 'discrete')).toBe(0.5);
		expect(getRatio('1Gi', '0', 'discrete')).toBeNull();
	});
});
