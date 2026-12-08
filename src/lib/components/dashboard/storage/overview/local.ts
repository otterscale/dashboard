// Pure calculations behind the Local disks section: the aiDAPTIV drives TopoLVM carves into
// volumes, one volume group per node, outside Ceph. No PromQL and no strings here.

import type { Level } from './ceph';

/** The CSI provisioner of the StorageClasses on local disks. */
export const LOCAL_PROVISIONER = 'topolvm.io';

/**
 * Whether a claim is a model's KV cache: one that fills up by design and then evicts, so "full"
 * is its normal state and not a warning. Kubernetes exports no label that says so; the claims
 * a model's Pods create are named `<pod>-kv-cache-…` or `<pod>-kv-offload-…`.
 */
export function isCacheVolume(claim: string): boolean {
	return /-kv-(cache|offload)(-|$)/.test(claim);
}

export type LocalPool = { node: string; size: number; available: number };
/** A PVC on a local disk; `node` is unknown for one no Pod has mounted in the past 7 days. */
export type LocalClaim = { requested: number; node?: string };

export type LocalNode = {
	node: string;
	size: number;
	free: number;
	/** Allocated share of the volume group, 0–100. */
	pct: number;
	/** Requested by the PVCs known to live on this node, and how many they are. */
	volumes: number;
	count: number;
	/** Allocated but not by those PVCs: logical volumes Kubernetes does not manage. */
	other: number;
};

export type LocalDisks = {
	nodes: LocalNode[];
	size: number;
	free: number;
	allocated: number;
	pct: number;
	/** Requested by every PVC on a local StorageClass, placed on a node or not. */
	requested: number;
	count: number;
	other: number;
	/** The node with the most free space: a volume lives on one node, so this is what still fits. */
	roomiest: LocalNode;
	fullest: LocalNode;
};

const share = (part: number, total: number) => (total > 0 ? (100 * part) / total : 0);

/** Undefined when no node reports a volume group. */
export function localDisks(pools: LocalPool[], claims: LocalClaim[]): LocalDisks | undefined {
	// One row per node: a node with several device classes is still one place a volume can live.
	const byNode = new Map<string, { size: number; free: number }>();
	for (const pool of pools) {
		const row = byNode.get(pool.node) ?? { size: 0, free: 0 };
		row.size += pool.size;
		row.free += Math.max(0, pool.available);
		byNode.set(pool.node, row);
	}
	if (byNode.size === 0) return undefined;
	const placed = new Map<string, { bytes: number; count: number }>();
	for (const claim of claims) {
		if (claim.node === undefined || !byNode.has(claim.node)) continue;
		const row = placed.get(claim.node) ?? { bytes: 0, count: 0 };
		row.bytes += claim.requested;
		row.count += 1;
		placed.set(claim.node, row);
	}
	const nodes = [...byNode]
		.map(([node, { size, free }]): LocalNode => {
			const allocated = Math.max(0, size - free);
			const volumes = Math.min(allocated, placed.get(node)?.bytes ?? 0);
			return {
				node,
				size,
				free,
				pct: share(allocated, size),
				volumes,
				count: placed.get(node)?.count ?? 0,
				other: allocated - volumes
			};
		})
		.sort((a, b) => a.node.localeCompare(b.node));
	const sum = (pick: (n: LocalNode) => number) => nodes.reduce((total, n) => total + pick(n), 0);
	const size = sum((n) => n.size);
	const free = sum((n) => n.free);
	return {
		nodes,
		size,
		free,
		allocated: size - free,
		pct: share(size - free, size),
		requested: claims.reduce((total, c) => total + c.requested, 0),
		count: claims.length,
		other: sum((n) => n.other),
		roomiest: nodes.reduce((best, n) => (n.free > best.free ? n : best)),
		fullest: nodes.reduce((worst, n) => (n.pct > worst.pct ? n : worst))
	};
}

/**
 * Allocation is a warning from 85 %: little room is left for a new volume. Never critical,
 * since a volume group handed out in full still serves every volume on it.
 */
export function localLevel(pct: number): Level {
	return pct >= 85 ? 'orange' : 'green';
}
