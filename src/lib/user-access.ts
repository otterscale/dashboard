import type { ClusterMetricsAccess } from '$lib/cluster-metrics-access';
import type { AccessReview } from '$lib/server/access-review';
import type { User } from '$lib/server/session';

export const USER_ACCESS = 'app:user-access';

export interface UserAccess {
	user: User;
	clusterAdmin: AccessReview;
	clusterMetricsAccess: ClusterMetricsAccess;
	/** Until a newer token is due. A duration, because the clocks of the server and the browser differ. */
	currentForMs: number;
}

const TIMEOUT_MS = 30_000;

/** The newest answer, by the one a page was loaded with: pages that are only preloaded have their own. */
const newest = new WeakMap<UserAccess, { access: UserAccess; until: number }>();
let asking = false;

function newestFor(loaded: UserAccess) {
	const known = newest.get(loaded) ?? {
		access: loaded,
		until: Date.now() + loaded.currentForMs
	};
	newest.set(loaded, known);
	return known;
}

export function knownAccess(loaded: UserAccess): UserAccess {
	return newestFor(loaded).access;
}

/** Asks for a newer answer once one is due. Whatever fails keeps what is known, and is asked again next time. */
export async function refreshAccess(loaded: UserAccess, cluster = ''): Promise<UserAccess> {
	const { access: before, until } = newestFor(loaded);
	if (asking || Date.now() < until) return before;

	asking = true;
	try {
		const response = await fetch(`/rest/user-access?cluster=${encodeURIComponent(cluster)}`, {
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim());
		const now: UserAccess = await response.json();

		const reviews = [now.clusterAdmin, now.clusterMetricsAccess];
		const access = {
			...now,
			clusterAdmin: now.clusterAdmin === 'unknown' ? before.clusterAdmin : now.clusterAdmin,
			clusterMetricsAccess:
				now.clusterMetricsAccess === 'unknown'
					? before.clusterMetricsAccess
					: now.clusterMetricsAccess
		};
		newest.set(loaded, {
			access,
			until: reviews.includes('unknown') ? until : Date.now() + now.currentForMs
		});
		return access;
	} catch (e) {
		console.warn('Failed to refresh the access of the signed-in user:', e);
		return before;
	} finally {
		asking = false;
	}
}
