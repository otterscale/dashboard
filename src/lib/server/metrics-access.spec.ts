import { describe, expect, it, vi } from 'vitest';

import { checkClusterMetricsAccess, CLUSTER_METRICS_ACCESS } from './metrics-access';

describe('checkClusterMetricsAccess', () => {
	it('asks the hub for the exact attribute the server checks', async () => {
		const f = vi.fn(async () => Response.json({ object: { status: { allowed: true } } }));
		await expect(checkClusterMetricsAccess(f as unknown as typeof fetch, 'c1')).resolves.toBe(
			'allowed'
		);

		const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
		const manifest = JSON.parse(atob(JSON.parse(init.body as string).manifest));
		expect(manifest.spec.resourceAttributes).toEqual(CLUSTER_METRICS_ACCESS);
		expect(CLUSTER_METRICS_ACCESS).toEqual({
			verb: 'get',
			group: 'monitoring.coreos.com',
			resource: 'prometheuses',
			subresource: 'api',
			namespace: 'monitoring',
			name: 'prometheus-stack-kube-prom-prometheus'
		});
	});
});
