import { describe, expect, it } from 'vitest';

import { GIB } from './ceph';
import { isCacheVolume, localDisks, localLevel } from './local';

const TIB = 1024 * GIB;

describe('isCacheVolume', () => {
	it("knows a model's KV cache claims by name", () => {
		expect(isCacheVolume('glm-5-3-flash-kserve-686866ddf4-snv6b-kv-cache-secondary-0')).toBe(true);
		expect(isCacheVolume('x-qwen-ao-kserve-5cb549b5c6-sbcrr-kv-offload-storage')).toBe(true);
	});

	it('leaves every other claim alone', () => {
		expect(isCacheVolume('models-nvme')).toBe(false);
		expect(isCacheVolume('kv-cachet')).toBe(false);
	});
});

describe('localDisks', () => {
	it('answers nothing when no node reports a volume group', () => {
		expect(localDisks([], [{ requested: GIB }])).toBeUndefined();
	});

	it('splits what is allocated into PVC volumes and other use, node by node', () => {
		const disks = localDisks(
			[
				{ node: 'b', size: 15 * TIB, available: 0.5 * TIB },
				{ node: 'a', size: 15 * TIB, available: 4 * TIB }
			],
			[{ requested: 1000 * GIB, node: 'b' }]
		);
		expect(disks?.nodes.map((n) => n.node)).toEqual(['a', 'b']);
		expect(disks?.nodes[0]).toMatchObject({ volumes: 0, count: 0, other: 11 * TIB });
		expect(disks?.nodes[1]).toMatchObject({
			volumes: 1000 * GIB,
			count: 1,
			other: 14.5 * TIB - 1000 * GIB
		});
		expect(disks).toMatchObject({
			size: 30 * TIB,
			free: 4.5 * TIB,
			allocated: 25.5 * TIB,
			pct: 85,
			requested: 1000 * GIB,
			count: 1
		});
		expect(disks?.roomiest.node).toBe('a');
		expect(disks?.fullest.node).toBe('b');
	});

	it('counts a claim without a known node in the total, on no node', () => {
		const disks = localDisks(
			[{ node: 'a', size: 10 * GIB, available: 4 * GIB }],
			[{ requested: 2 * GIB }, { requested: 3 * GIB, node: 'gone' }]
		);
		expect(disks).toMatchObject({ requested: 5 * GIB, count: 2, other: 6 * GIB });
		expect(disks?.nodes[0]).toMatchObject({ volumes: 0, count: 0 });
	});

	it('never shows more PVC volumes on a node than the node has allocated', () => {
		const disks = localDisks(
			[{ node: 'a', size: 10 * GIB, available: 8 * GIB }],
			[{ requested: 5 * GIB, node: 'a' }]
		);
		expect(disks?.nodes[0]).toMatchObject({ volumes: 2 * GIB, other: 0 });
	});

	it("adds up a node's device classes", () => {
		const disks = localDisks(
			[
				{ node: 'a', size: 10 * GIB, available: 4 * GIB },
				{ node: 'a', size: 6 * GIB, available: 4 * GIB }
			],
			[]
		);
		expect(disks?.nodes).toHaveLength(1);
		expect(disks?.nodes[0]).toMatchObject({ size: 16 * GIB, free: 8 * GIB, pct: 50 });
	});
});

describe('localLevel', () => {
	it('warns from 85 % allocated and is never critical', () => {
		expect(localLevel(84.9)).toBe('green');
		expect(localLevel(85)).toBe('orange');
		expect(localLevel(100)).toBe('orange');
	});
});
