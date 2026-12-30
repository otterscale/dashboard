import type { UserAccess } from '$lib/user-access';

import { checkClusterAdmin } from './access-review';
import { checkClusterMetricsAccess } from './metrics-access';
import { refreshDueAt } from './refresh';
import type { Session } from './session';
import { signedInUser } from './signed-in-user';

export async function userAccess(
	svelteFetch: typeof fetch,
	session: Session,
	cluster: string | undefined
): Promise<UserAccess> {
	const [clusterAdmin, clusterMetricsAccess] = cluster
		? await Promise.all([
				checkClusterAdmin(svelteFetch, cluster),
				checkClusterMetricsAccess(svelteFetch, cluster)
			])
		: (['denied', 'denied'] as const);
	return {
		user: signedInUser(session),
		clusterAdmin,
		clusterMetricsAccess,
		currentForMs: refreshDueAt(session.tokenSet.accessTokenExpiresAt) - Date.now()
	};
}
