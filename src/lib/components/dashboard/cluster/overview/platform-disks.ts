import type { InstantVector } from 'prometheus-query';

import type { Tone } from '$lib/components/dashboard/kit';
import {
	PVC_FULL_IN_WARN_DAYS,
	pvcLevel
} from '$lib/components/dashboard/storage/analytics/lib/model';
import { fullInDays } from '$lib/components/dashboard/storage/overview/ceph';

// The disks the platform's own services keep their data on. A full one stops the service for
// every workspace (a full Harbor registry refuses every push), yet in Storage's PVC ranking it
// sits among the workspaces' volumes. Platform services and Platform checks both read it here.
//
// Claims are found by name, not through the service's pods: Keycloak's data is its database's
// volume, mounted by a pod the service's own pattern does not match.

/** Which claims are a service's, by the names the otterscale and kube-prometheus-stack charts give. */
export const SERVICE_CLAIMS: { service: string; namespace: string; claims: RegExp }[] = [
	{ service: 'Keycloak', namespace: 'otterscale-system', claims: /^otterscale-keycloak-/ },
	// registry, jobservice, and the database, redis and trivy StatefulSets' `data-…` claims.
	{ service: 'Harbor', namespace: 'otterscale-system', claims: /(^|-)otterscale-harbor-/ },
	{ service: 'Prometheus', namespace: 'monitoring', claims: /^prometheus-.+-db-prometheus-/ }
];

const NAMESPACES = 'otterscale-system|monitoring';
const CLAIM = 'namespace, persistentvolumeclaim';
const USED = `kubelet_volume_stats_used_bytes{namespace=~"${NAMESPACES}"}`;
const perClaim = (expr: string) => `max by (${CLAIM}) (${expr})`;

export const DISK_QUERIES = {
	diskUsed: perClaim(USED),
	diskCapacity: perClaim(`kubelet_volume_stats_capacity_bytes{namespace=~"${NAMESPACES}"}`),
	// The 7-day average, as Storage's PVC ranking: net change over 7 days ÷ 7; a claim not
	// reported at both ends falls back to the slope of what there is.
	diskPerDay: `(${perClaim(USED)} - ${perClaim(`${USED} offset 7d`)}) / 7 or ${perClaim(`deriv(${USED}[7d])`)} * 86400`,
	// Prometheus's size-based retention (`retentionSize`); 0 when only a time limit is set.
	diskRetention: 'max(prometheus_tsdb_retention_limit_bytes)'
};

export type DiskResults = Partial<Record<keyof typeof DISK_QUERIES, InstantVector[]>>;

export type DiskClaim = {
	namespace: string;
	name: string;
	used: number;
	capacity: number;
	pct: number;
	/** Days until full at the 7-day growth; undefined when flat or when retention bounds it. */
	fullIn?: number;
};

export type ServiceDisk = {
	service: string;
	/** Fullest first. */
	claims: DiskClaim[];
	/** The fullest claim: the one the row shows and links to. */
	top: DiskClaim;
	/** The soonest Full in among the claims. */
	fullIn?: number;
	tone: Tone;
};

function byClaim(vectors: InstantVector[] | undefined): Map<string, number> {
	const map = new Map<string, number>();
	for (const series of vectors ?? []) {
		const labels = series.metric.labels as Record<string, string>;
		const value = Number(series.value?.value);
		if (Number.isFinite(value))
			map.set(`${labels.namespace}/${labels.persistentvolumeclaim}`, value);
	}
	return map;
}

/** The same scale as Storage's PVC ranking: 80 / 90 % used, or full within 30 days. */
export function diskTone(pct: number, fullIn: number | undefined): Tone {
	const level = pvcLevel(pct);
	if (level === 'red') return 'bad';
	if (level === 'orange') return 'warn';
	return fullIn !== undefined && fullIn < PVC_FULL_IN_WARN_DAYS ? 'warn' : 'ok';
}

/** One entry per service that has a reported volume, in SERVICE_CLAIMS order. */
export function buildServiceDisks(r: DiskResults | null | undefined): ServiceDisk[] {
	const used = byClaim(r?.diskUsed);
	const capacity = byClaim(r?.diskCapacity);
	const perDay = byClaim(r?.diskPerDay);
	const retention = Number(r?.diskRetention?.[0]?.value?.value);

	const disks: ServiceDisk[] = [];
	for (const { service, namespace, claims: pattern } of SERVICE_CLAIMS) {
		const claims: DiskClaim[] = [];
		for (const [key, u] of used) {
			const [ns, name] = key.split('/');
			const c = capacity.get(key);
			if (ns !== namespace || !pattern.test(name) || !c) continue;
			// Prometheus deletes its oldest blocks at the size limit, so below the volume's size
			// the growth stops there: a Full in would name a day that never comes.
			const bounded = service === 'Prometheus' && retention > 0 && retention < c;
			claims.push({
				namespace: ns,
				name,
				used: u,
				capacity: c,
				pct: (100 * u) / c,
				fullIn: bounded ? undefined : fullInDays(c - u, perDay.get(key))
			});
		}
		if (claims.length === 0) continue;
		claims.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
		const soonest = Math.min(...claims.map((claim) => claim.fullIn ?? Infinity));
		const fullIn = Number.isFinite(soonest) ? soonest : undefined;
		const tones = claims.map((claim) => diskTone(claim.pct, claim.fullIn));
		disks.push({
			service,
			claims,
			top: claims[0],
			fullIn,
			tone: tones.includes('bad') ? 'bad' : tones.includes('warn') ? 'warn' : 'ok'
		});
	}
	return disks;
}

/** The service whose disk fills first; undefined when none is growing. */
export function fillsFirst(disks: ServiceDisk[]): ServiceDisk | undefined {
	return disks
		.filter((disk) => disk.fullIn !== undefined)
		.sort((a, b) => (a.fullIn ?? 0) - (b.fullIn ?? 0))[0];
}

/** The service with the fullest disk. */
export function fullest(disks: ServiceDisk[]): ServiceDisk | undefined {
	return [...disks].sort((a, b) => b.top.pct - a.top.pct)[0];
}
