import type { InstantVector } from 'prometheus-query';
import { describe, expect, it } from 'vitest';

import { disksCheck } from './platform-checks-source.svelte';
import { buildServiceDisks, type DiskResults, fillsFirst, fullest } from './platform-disks';

const GIB = 1024 ** 3;
const SYSTEM = 'otterscale-system';
const PROMETHEUS_DB =
	'prometheus-prometheus-stack-kube-prom-prometheus-db-prometheus-prometheus-stack-kube-prom-prometheus-0';

const vector = (namespace: string, claim: string, value: number) =>
	({
		metric: { labels: { namespace, persistentvolumeclaim: claim } },
		value: { value }
	}) as unknown as InstantVector;
const scalar = (value: number) =>
	({ metric: { labels: {} }, value: { value } }) as unknown as InstantVector;

type Claim = [
	namespace: string,
	name: string,
	usedGiB: number,
	sizeGiB: number,
	perDayGiB?: number
];

function results(claims: Claim[], retentionGiB?: number): DiskResults {
	return {
		diskUsed: claims.map(([ns, name, used]) => vector(ns, name, used * GIB)),
		diskCapacity: claims.map(([ns, name, , size]) => vector(ns, name, size * GIB)),
		diskPerDay: claims
			.filter((claim) => claim[4] !== undefined)
			.map(([ns, name, , , perDay]) => vector(ns, name, (perDay ?? 0) * GIB)),
		diskRetention: retentionGiB === undefined ? [] : [scalar(retentionGiB * GIB)]
	};
}

// The claims of a cluster installed from the otterscale and kube-prometheus-stack charts.
const CLUSTER: Claim[] = [
	[SYSTEM, 'otterscale-harbor-registry', 374, 492, 0.8],
	[SYSTEM, 'database-data-otterscale-harbor-database-0', 0.07, 1, 0],
	[SYSTEM, 'data-otterscale-harbor-redis-0', 0.001, 1, 0],
	[SYSTEM, 'otterscale-harbor-jobservice', 0.001, 1, 0],
	[SYSTEM, 'data-otterscale-harbor-trivy-0', 0, 5, 0],
	[SYSTEM, 'otterscale-keycloak-postgres-data', 0.07, 19.5, 0],
	['monitoring', PROMETHEUS_DB, 6.5, 48.9, 0.72],
	// A workspace's volume in a namespace the query would not return, and one that is no service's.
	[SYSTEM, 'something-else', 9, 10, 1]
];

describe('buildServiceDisks', () => {
	it('groups the claims by service and shows the fullest', () => {
		const disks = buildServiceDisks(results(CLUSTER, 35));
		expect(disks.map((disk) => disk.service)).toEqual(['Keycloak', 'Harbor', 'Prometheus']);
		const harbor = disks[1];
		expect(harbor.claims).toHaveLength(5);
		expect(harbor.top.name).toBe('otterscale-harbor-registry');
		expect(Math.round(harbor.top.pct)).toBe(76);
		expect(Math.round(harbor.fullIn ?? 0)).toBe(148);
		expect(harbor.tone).toBe('ok');
	});

	it('finds Keycloak by its database volume and gives a flat one no Full in', () => {
		const keycloak = buildServiceDisks(results(CLUSTER, 35))[0];
		expect(keycloak.top.name).toBe('otterscale-keycloak-postgres-data');
		expect(keycloak.fullIn).toBeUndefined();
	});

	it('gives Prometheus no Full in while its size retention is below the volume', () => {
		const bounded = buildServiceDisks(results(CLUSTER, 35))[2];
		expect(bounded.fullIn).toBeUndefined();
		expect(bounded.tone).toBe('ok');
		// No size limit (0), or one the volume cannot hold: it does fill.
		for (const retention of [0, 60, undefined]) {
			const open = buildServiceDisks(results(CLUSTER, retention))[2];
			expect(Math.round(open.fullIn ?? 0)).toBe(59);
		}
	});

	it('warns from 80 % used or when full within 30 days, and is critical from 90 %', () => {
		const tone = (claim: Claim) => buildServiceDisks(results([claim]))[0].tone;
		expect(tone([SYSTEM, 'otterscale-harbor-registry', 79, 100, 0])).toBe('ok');
		expect(tone([SYSTEM, 'otterscale-harbor-registry', 84, 100, 0])).toBe('warn');
		expect(tone([SYSTEM, 'otterscale-harbor-registry', 93, 100, 0])).toBe('bad');
		expect(tone([SYSTEM, 'otterscale-harbor-registry', 40, 100, 3])).toBe('warn');
	});

	it('is flagged by any of its claims, not only the fullest', () => {
		const [harbor] = buildServiceDisks(
			results([
				[SYSTEM, 'otterscale-harbor-registry', 50, 100, 0],
				[SYSTEM, 'database-data-otterscale-harbor-database-0', 0.4, 1, 0.1]
			])
		);
		expect(harbor.top.name).toBe('otterscale-harbor-registry');
		expect(harbor.tone).toBe('warn');
	});

	it('is empty when nothing was reported', () => {
		expect(buildServiceDisks(null)).toEqual([]);
		expect(buildServiceDisks(results([]))).toEqual([]);
	});
});

describe('fillsFirst and fullest', () => {
	it('pick by days left and by share used', () => {
		const disks = buildServiceDisks(results(CLUSTER));
		expect(fillsFirst(disks)?.service).toBe('Prometheus');
		expect(fullest(disks)?.service).toBe('Harbor');
		expect(fillsFirst(buildServiceDisks(results(CLUSTER, 35)))?.service).toBe('Harbor');
	});

	it('has nothing to pick when no disk grows', () => {
		const flat = buildServiceDisks(
			results([[SYSTEM, 'otterscale-keycloak-postgres-data', 1, 20, 0]])
		);
		expect(fillsFirst(flat)).toBeUndefined();
		expect(fullest(flat)?.service).toBe('Keycloak');
	});
});

describe('disksCheck', () => {
	it('cannot be read without Prometheus, and has nothing to judge without volumes', () => {
		expect(disksCheck(undefined).state).toBe('unknown');
		expect(disksCheck([]).state).toBe('none');
	});

	it('is ok with the disk that fills first', () => {
		const check = disksCheck(buildServiceDisks(results(CLUSTER, 35)));
		expect(check.state).toBe('ok');
		expect(check.value).toContain('148');
		expect(check.detail).toContain('Harbor');
	});

	it('names the share once a disk is past 80 %', () => {
		const check = disksCheck(
			buildServiceDisks(results([[SYSTEM, 'otterscale-harbor-registry', 84, 100, 0.1]]))
		);
		expect(check.state).toBe('warning');
		expect(check.value).toContain('Harbor');
		expect(check.value).toContain('84%');
		expect(check.detail).toBe('otterscale-harbor-registry');
	});

	it('is critical from 90 % and counts the disks that need attention', () => {
		const check = disksCheck(
			buildServiceDisks(
				results([
					[SYSTEM, 'otterscale-harbor-registry', 84, 100, 0],
					['monitoring', PROMETHEUS_DB, 46, 50, 0]
				])
			)
		);
		expect(check.state).toBe('critical');
		expect(check.value).toContain('Prometheus');
		expect(check.detail).toContain('2');
	});

	it('says how soon a disk fills when that is what flags it', () => {
		const check = disksCheck(
			buildServiceDisks(results([[SYSTEM, 'otterscale-harbor-registry', 40, 100, 3]]))
		);
		expect(check.state).toBe('warning');
		expect(check.value).toContain('20');
		expect(check.detail).toContain('Harbor');
	});
});
