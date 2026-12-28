import type { ClusterMetricsAccess } from '$lib/cluster-metrics-access';
import type { AccessReview } from '$lib/server/access-review';
import type { SelfSubjectRulesReviewStatus } from '$lib/server/rules-review';
import type { User } from '$lib/server/session';

export const USER_ACCESS = 'app:user-access';

export interface UserAccess {
	user: User;
	clusterAdmin: AccessReview;
	clusterMetricsAccess: ClusterMetricsAccess;
	/** Until a newer token is due. A duration, because the clocks of the server and the browser differ. */
	currentForMs: number;
}

/** `rules` is there when a namespace was named, and null when they could not be read. */
export interface RefreshedAccess extends UserAccess {
	rules?: SelfSubjectRulesReviewStatus | null;
}

export interface LoadedWorkspace {
	namespace: string;
	selfsubjectrulesreviewStatus: SelfSubjectRulesReviewStatus;
}

const TIMEOUT_MS = 30_000;

/** The newest answer, by the one a page was loaded with: pages that are only preloaded have their own. */
const newest = new WeakMap<UserAccess, { access: UserAccess; until: number }>();
const newestRules = new WeakMap<LoadedWorkspace, SelfSubjectRulesReviewStatus>();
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

export function knownRules(workspace: LoadedWorkspace): SelfSubjectRulesReviewStatus {
	return newestRules.get(workspace) ?? workspace.selfsubjectrulesreviewStatus;
}

/** Incomplete rules may lack some that still hold, so they never replace complete ones. */
function takeRules(
	workspace: LoadedWorkspace,
	rules: SelfSubjectRulesReviewStatus | null | undefined
): boolean {
	if (!rules || (rules.incomplete && !knownRules(workspace).incomplete)) return false;
	newestRules.set(workspace, rules);
	return true;
}

/** Asks for a newer answer once one is due. Whatever fails keeps what is known, and is asked again next time. */
export async function refreshAccess(
	loaded: UserAccess,
	cluster = '',
	workspace?: LoadedWorkspace
): Promise<UserAccess> {
	const { access: before, until } = newestFor(loaded);
	if (asking || Date.now() < until) return before;

	asking = true;
	try {
		const namespace = workspace?.namespace ?? '';
		const query = new URLSearchParams({ cluster, namespace });
		const response = await fetch(`/rest/user-access?${query}`, {
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim());
		const { rules, ...now }: RefreshedAccess = await response.json();

		const reviews = [now.clusterAdmin, now.clusterMetricsAccess];
		const answered =
			(!workspace?.namespace || takeRules(workspace, rules)) && !reviews.includes('unknown');
		const access = {
			...now,
			clusterAdmin: now.clusterAdmin === 'unknown' ? before.clusterAdmin : now.clusterAdmin,
			clusterMetricsAccess:
				now.clusterMetricsAccess === 'unknown'
					? before.clusterMetricsAccess
					: now.clusterMetricsAccess
		};
		newest.set(loaded, { access, until: answered ? Date.now() + now.currentForMs : until });
		return access;
	} catch (e) {
		console.warn('Failed to refresh the access of the signed-in user:', e);
		return before;
	} finally {
		asking = false;
	}
}
