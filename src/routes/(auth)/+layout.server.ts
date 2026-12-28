import { redirect } from '@sveltejs/kit';

import * as env from '$app/env/private';
import type { ClusterMetricsAccess } from '$lib/cluster-metrics-access';
import { type AccessReview, checkClusterAdmin } from '$lib/server/access-review';
import { checkClusterMetricsAccess } from '$lib/server/metrics-access';
import { refreshDueAt } from '$lib/server/refresh';
import { signedInUser } from '$lib/server/signed-in-user';
import { SIGNED_IN_USER } from '$lib/signed-in-user';

import type { LayoutServerLoad } from './$types';

/**
 * Whether the import-cluster wizard's `curl` needs `-k`.
 *
 * NODE_EXTRA_CA_CERTS is set exactly when this dashboard had to be told about a
 * private CA to reach the otterscale API at all. The values URL the wizard hands
 * out is served by that same API, so the operator's `curl` meets the same
 * certificate — without a bundle to point at, since `helm install -f <url>`
 * accepts no TLS options. It is a real process env var read at Node startup, so
 * it can only be observed here, not from the browser.
 */
const agentValuesInsecureTLS = Boolean(env.NODE_EXTRA_CA_CERTS);

export const load: LayoutServerLoad = async ({ locals, params, fetch, depends }) => {
	const session = locals.session;
	if (!session) {
		throw redirect(307, '/');
	}

	// The layout asks for this again once a new token is due.
	depends(SIGNED_IN_USER);

	let clusterAdmin: AccessReview = 'denied';
	let clusterMetricsAccess: ClusterMetricsAccess = 'denied';
	if (params.cluster) {
		[clusterAdmin, clusterMetricsAccess] = await Promise.all([
			checkClusterAdmin(fetch, params.cluster),
			checkClusterMetricsAccess(fetch, params.cluster)
		]);
	}

	return {
		user: signedInUser(session),
		userCurrentUntil: refreshDueAt(session.tokenSet.accessTokenExpiresAt),
		isClusterAdmin: clusterAdmin === 'allowed',
		clusterMetricsAccess,
		// What pages draw from: only a yes counts, so unknown draws the regular view.
		canViewClusterMetrics: clusterMetricsAccess === 'allowed',
		agentValuesInsecureTLS
	};
};
