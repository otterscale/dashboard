import type { ClusterMetricsAccess } from '$lib/cluster-metrics-access';

import { reviewAccess } from './access-review';

/**
 * The attribute the OtterScale server checks before answering cluster-scope
 * PromQL (otterscale internal/core/access.go, ClusterMetricsAccess). Kept
 * identical so the dashboard shows a viewer exactly the pages the server will
 * serve them.
 */
export const CLUSTER_METRICS_ACCESS = {
	verb: 'get',
	group: 'monitoring.coreos.com',
	resource: 'prometheuses',
	subresource: 'api',
	namespace: 'monitoring',
	name: 'prometheus-stack-kube-prom-prometheus'
} as const;

/** Whether the signed-in user may read cluster-scope metrics on `cluster`. */
export function checkClusterMetricsAccess(
	svelteFetch: typeof fetch,
	cluster: string
): Promise<ClusterMetricsAccess> {
	return reviewAccess(svelteFetch, cluster, CLUSTER_METRICS_ACCESS, 'cluster metrics access');
}
