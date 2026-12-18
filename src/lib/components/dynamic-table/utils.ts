import type { JsonValue } from '@bufbuild/protobuf';

import type { QuantityType } from './dynamic-table-cells/quantity-cell.svelte';

function findSuffix(quantity: string): string {
	let ix = quantity.length - 1;
	while (ix >= 0 && !/[.0-9]/.test(quantity.charAt(ix))) {
		ix--;
	}
	return ix === -1 ? '' : quantity.substring(ix + 1);
}

function quantityToScalar(quantity: string): number | bigint {
	if (!quantity) {
		return 0;
	}
	const suffix = findSuffix(quantity);
	if (suffix === '') {
		const num = Number(quantity).valueOf();
		if (isNaN(num)) {
			throw new Error('Unknown quantity ' + quantity);
		}
		return num;
	}
	// BigInt reads whole numbers only: multiply a decimal such as 1.5Gi as a number, then round.
	const number = quantity.slice(0, -suffix.length);
	if (number.includes('.') && !['n', 'u', 'm'].includes(suffix)) {
		return BigInt(Math.round(Number(number) * Number(quantityToScalar(`1${suffix}`))));
	}
	switch (suffix) {
		case 'n':
			return Number(quantity.substr(0, quantity.length - 1)).valueOf() / 1_000_000_000.0;
		case 'u':
			return Number(quantity.substr(0, quantity.length - 1)).valueOf() / 1_000_000.0;
		case 'm':
			return Number(quantity.substr(0, quantity.length - 1)).valueOf() / 1000.0;
		case 'k':
			return BigInt(quantity.substr(0, quantity.length - 1)) * BigInt(1000);
		case 'M':
			return BigInt(quantity.substr(0, quantity.length - 1)) * BigInt(1000 * 1000);
		case 'G':
			return BigInt(quantity.substr(0, quantity.length - 1)) * BigInt(1000 * 1000 * 1000);
		case 'T':
			return (
				BigInt(quantity.substr(0, quantity.length - 1)) * BigInt(1000 * 1000 * 1000) * BigInt(1000)
			);
		case 'P':
			return (
				BigInt(quantity.substr(0, quantity.length - 1)) *
				BigInt(1000 * 1000 * 1000) *
				BigInt(1000 * 1000)
			);
		case 'E':
			return (
				BigInt(quantity.substr(0, quantity.length - 1)) *
				BigInt(1000 * 1000 * 1000) *
				BigInt(1000 * 1000 * 1000)
			);
		case 'Ki':
			return BigInt(quantity.substr(0, quantity.length - 2)) * BigInt(1024);
		case 'Mi':
			return BigInt(quantity.substr(0, quantity.length - 2)) * BigInt(1024 * 1024);
		case 'Gi':
			return BigInt(quantity.substr(0, quantity.length - 2)) * BigInt(1024 * 1024 * 1024);
		case 'Ti':
			return (
				BigInt(quantity.substr(0, quantity.length - 2)) * BigInt(1024 * 1024 * 1024) * BigInt(1024)
			);
		case 'Pi':
			return (
				BigInt(quantity.substr(0, quantity.length - 2)) *
				BigInt(1024 * 1024 * 1024) *
				BigInt(1024 * 1024)
			);
		case 'Ei':
			return (
				BigInt(quantity.substr(0, quantity.length - 2)) *
				BigInt(1024 * 1024 * 1024) *
				BigInt(1024 * 1024 * 1024)
			);
		default:
			throw new Error(`Unknown suffix: ${suffix}`);
	}
}

function formatWithDecimalSuffix(value: bigint): { value: number; unit: string } {
	const units = [
		{ value: BigInt(1e18), symbol: 'E' },
		{ value: BigInt(1e15), symbol: 'P' },
		{ value: BigInt(1e12), symbol: 'T' },
		{ value: BigInt(1e9), symbol: 'G' },
		{ value: BigInt(1e6), symbol: 'M' },
		{ value: BigInt(1e3), symbol: 'k' },
		{ value: BigInt(1), symbol: '' }
	];
	for (const unit of units) {
		if (value >= unit.value) {
			const number = Number(value) / Number(unit.value);
			return {
				value: number,
				unit: unit.symbol
			};
		}
	}
	return {
		value: Number(value),
		unit: ''
	};
}

/**
 * Number of bytes represented by one unit of a binary suffix (`''`, `Ki`, `Mi`, ...).
 * Use to convert a scalar whose base unit is not bytes (e.g. `nvidia.com/gpumem`
 * is expressed in `Mi`) into bytes before formatting.
 */
const binarySuffixFactors: Record<string, bigint> = {
	'': BigInt(1),
	Ki: BigInt(2) ** BigInt(10),
	Mi: BigInt(2) ** BigInt(20),
	Gi: BigInt(2) ** BigInt(30),
	Ti: BigInt(2) ** BigInt(40),
	Pi: BigInt(2) ** BigInt(50),
	Ei: BigInt(2) ** BigInt(60)
};

/**
 * Convert a scalar to a BigInt, rounding a fraction to the nearest whole number.
 *
 * `BigInt(1.5)` throws, and a valid quantity can resolve to a fraction:
 * Kubernetes stores `64.1Gi` as `68826850918400m`, which is 68826850918.4 bytes.
 */
function toWholeNumber(scalar: number | bigint): bigint {
	return typeof scalar === 'bigint' ? scalar : BigInt(Math.round(scalar));
}

/**
 * Convert a Kubernetes quantity to a byte count.
 *
 * `baseUnit` is the unit the scalar counts in, for resources not measured in
 * bytes: `nvidia.com/gpumem` counts `Mi`, so `2048` is 2048 MiB. Kubernetes
 * resolves any suffix into the scalar first, so a suffixed quantity counts that
 * many base units — `88888Gi` is 88888 * 2^30 MiB, which is what the quota
 * controller enforces, not 88888 GiB.
 */
function quantityToBytes(quantity: string, baseUnit?: string): bigint {
	const scalar = quantityToScalar(quantity);
	const factor = (baseUnit && binarySuffixFactors[baseUnit]) || BigInt(1);
	// Multiply a fraction before rounding it: 1.1 counted in Mi is 1.1 MiB, not 1 MiB.
	return typeof scalar === 'bigint' ? scalar * factor : toWholeNumber(scalar * Number(factor));
}

function formatWithBinarySuffix(value: bigint): { value: number; unit: string } {
	const units = [
		{ value: BigInt(2) ** BigInt(60), symbol: 'Ei' },
		{ value: BigInt(2) ** BigInt(50), symbol: 'Pi' },
		{ value: BigInt(2) ** BigInt(40), symbol: 'Ti' },
		{ value: BigInt(2) ** BigInt(30), symbol: 'Gi' },
		{ value: BigInt(2) ** BigInt(20), symbol: 'Mi' },
		{ value: BigInt(2) ** BigInt(10), symbol: 'Ki' },
		{ value: BigInt(1), symbol: '' }
	];
	for (const unit of units) {
		if (value >= unit.value) {
			const number = Number(value) / Number(unit.value);
			return {
				value: number,
				unit: unit.symbol
			};
		}
	}
	return {
		value: Number(value),
		unit: ''
	};
}

/**
 * Compute `numerator / denominator` rounded to `digits` decimal places.
 *
 * - `continuous`: floating-point division for fractional operands
 *   (CPU cores, percentages, load averages). Returns a `toFixed` string.
 * - `discrete`: BigInt division with a 10^digits scale factor, downcast
 *   to Number. Use for integer quantities that may exceed 2^53, e.g.
 *   byte counts from storage units (`Ki`, `Mi`, `Gi`, ...). Operands are
 *   rounded to whole numbers first.
 *
 * Returns `null` if either operand is `null`, the denominator is zero,
 * or `type` is unrecognized.
 */
function getRatio(
	numerator: number | string | null,
	denominator: number | string | null,
	type: QuantityType,
	digits = 2
): JsonValue {
	if (numerator === null || denominator === null) return null;

	const numeratorScalar = quantityToScalar(String(numerator));
	const denominatorScalar = quantityToScalar(String(denominator));

	if (type === 'continuous') {
		if (Number(denominatorScalar) === 0) return null;
		return Number((Number(numeratorScalar) / Number(denominatorScalar)).toFixed(digits));
	}

	if (type === 'discrete') {
		const wholeNumerator = toWholeNumber(numeratorScalar);
		const wholeDenominator = toWholeNumber(denominatorScalar);
		if (wholeDenominator === 0n) return null;
		return (
			Number((wholeNumerator * BigInt(10) ** BigInt(digits)) / wholeDenominator) / 10 ** digits
		);
	}

	return null;
}

function format(value: string) {
	try {
		return JSON.stringify(JSON.parse(value), null, 4);
	} catch {
		return value;
	}
}

function jsonValueToDate(value: JsonValue | undefined): Date | null {
	// Type Check
	if (value === undefined || value === null) return null;
	if (typeof value === 'boolean') return null;

	// Value Check
	if (typeof value === 'string' && value.trim() === '') return null;

	// Transfer
	let date: Date;
	if (typeof value === 'number') {
		date = new Date(value);
	} else if (typeof value === 'string') {
		date = new Date(value);
	} else {
		date = new Date(String(value));
	}

	// Transfered Value Check
	if (Number.isNaN(date.getTime())) return null;

	return date;
}

function getTimeSpan(seconds: number) {
	if (seconds < 60) return { value: seconds, unit: 'second' };

	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return { value: minutes, unit: 'minute' };

	const hours = Math.floor(minutes / 60);
	if (hours < 24) return { value: hours, unit: 'hour' };

	const days = Math.floor(hours / 24);
	if (days < 7) return { value: days, unit: 'day' };

	const weeks = Math.floor(days / 7);
	if (weeks < 5) return { value: weeks, unit: 'week' };

	const months = Math.floor(days / 30);
	if (months < 12) return { value: months, unit: 'month' };

	const years = Math.floor(days / 365);
	return { value: years, unit: 'year' };
}

function getRelativeTime(now: number, timestamp: number) {
	const milliseconds = Math.max(timestamp, 0);

	const elapsedSeconds = Math.floor((now - milliseconds) / 1000);
	if (Math.abs(elapsedSeconds) < 5) return { value: 'Just', unit: 'now' };

	const { value, unit } = getTimeSpan(Math.abs(elapsedSeconds));

	// Future timestamps (e.g. a backup's expiration) read as "in 29 day".
	if (elapsedSeconds < 0) return { value: `in ${value}`, unit };

	return { value, unit };
}

type UISchemaType =
	| 'boolean'
	| 'number'
	| 'quantity'
	| 'time'
	| 'text'
	| 'item'
	| 'array'
	| 'array-of-enumeration'
	| 'array-of-object'
	| 'object'
	| 'object-of-key-value'
	| 'link'
	| 'ratio'
	| undefined;
function getDefaultUISchema(type: JsonValue, format?: JsonValue): UISchemaType {
	if (type === 'boolean') {
		return 'boolean';
	}
	if (type === 'number' || type === 'integer') {
		return 'number';
	}
	if (type === 'string' && (format === 'date' || format === 'date-time')) {
		return 'time';
	}
	if (type === 'string') {
		return 'text';
	}
	if (type === 'array') {
		return 'array';
	}
	if (type === 'object') {
		return 'object';
	}
	return undefined;
}

type DataSchemaType =
	| 'boolean'
	| 'number'
	| 'quantity'
	| 'time'
	| 'text'
	| 'array'
	| 'object'
	| undefined;
function getDefaultDataSchema(type: JsonValue | undefined, format?: JsonValue): DataSchemaType {
	if (type === 'boolean') {
		return 'boolean';
	}
	if (type === 'number' || type === 'integer') {
		return 'number';
	}
	if (type === 'string' && (format === 'date' || format === 'date-time')) {
		return 'time';
	}
	if (type === 'string') {
		return 'text';
	}
	if (type === 'array') {
		return 'array';
	}
	if (type === 'object') {
		return 'object';
	}
	return undefined;
}

export {
	binarySuffixFactors,
	format,
	formatWithBinarySuffix,
	formatWithDecimalSuffix,
	getDefaultDataSchema,
	getDefaultUISchema,
	getRatio,
	getRelativeTime,
	jsonValueToDate,
	quantityToBytes,
	quantityToScalar
};
export type { DataSchemaType, UISchemaType };
