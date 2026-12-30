import { knownAccess, USER_ACCESS } from '$lib/user-access';

import type { LayoutLoad } from './$types';

export const load: LayoutLoad = ({ data, depends }) => {
	depends(USER_ACCESS);

	const access = knownAccess(data);
	const { user, clusterAdmin, clusterMetricsAccess } = access;
	return {
		loadedAccess: data,
		access,
		user,
		clusterAdmin,
		// What pages draw from: only a yes counts, so unknown draws the regular view.
		isClusterAdmin: clusterAdmin === 'allowed',
		clusterMetricsAccess,
		canViewClusterMetrics: clusterMetricsAccess === 'allowed',
		agentValuesInsecureTLS: data.agentValuesInsecureTLS
	};
};
