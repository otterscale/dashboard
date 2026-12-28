/** What a cluster answers when asked whether someone may do something; unknown when it could not be asked. */
export type AccessReview = 'allowed' | 'denied' | 'unknown';

/** The `resourceAttributes` of an authorization.k8s.io/v1 SelfSubjectAccessReview. */
export interface ResourceAttributes {
	verb: string;
	group: string;
	resource: string;
	subresource?: string;
	namespace?: string;
	name?: string;
}

type AccessReviewResponse = { object?: { status?: { allowed?: boolean } } };

/** A failed check is asked once more: a tunnel blip should not hide pages from an admin. */
const ATTEMPTS = 2;

/**
 * Whether the signed-in user may do `attributes` on `cluster`, asked of that
 * cluster as them (a SelfSubjectAccessReview through the hub), so it counts
 * what they hold through a group as well. `subject` names the check in the log.
 *
 * The cluster's answer is final, so a denial is not asked again. A failure
 * (hub or tunnel error, or an unreadable answer) is asked once more and then
 * reads as unknown, which is logged; a denial is not.
 */
export async function reviewAccess(
	svelteFetch: typeof fetch,
	cluster: string,
	attributes: ResourceAttributes,
	subject: string
): Promise<AccessReview> {
	const init: RequestInit = {
		method: 'POST',
		headers: { 'x-proxy-target': 'api', 'Content-Type': 'application/json' },
		body: JSON.stringify({
			cluster,
			group: 'authorization.k8s.io',
			version: 'v1',
			resource: 'selfsubjectaccessreviews',
			manifest: btoa(
				JSON.stringify({
					apiVersion: 'authorization.k8s.io/v1',
					kind: 'SelfSubjectAccessReview',
					spec: { resourceAttributes: attributes }
				})
			)
		})
	};

	let failure: unknown;
	for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
		try {
			const response = await svelteFetch('/otterscale.resource.v1.ResourceService/Create', init);
			if (response.ok) {
				const data = (await response.json()) as AccessReviewResponse;
				return data.object?.status?.allowed === true ? 'allowed' : 'denied';
			}
			failure = `HTTP ${response.status}`;
		} catch (error) {
			failure = error;
		}
	}
	console.error(`Failed to check ${subject} on ${cluster} (${ATTEMPTS} attempts):`, failure);
	return 'unknown';
}

/** Everything on every resource: what the cluster-admin ClusterRole allows. */
const CLUSTER_ADMIN: ResourceAttributes = { verb: '*', group: '*', resource: '*' };

/** Whether the signed-in user administers `cluster`, personally or through a group. */
export function checkClusterAdmin(
	svelteFetch: typeof fetch,
	cluster: string
): Promise<AccessReview> {
	return reviewAccess(svelteFetch, cluster, CLUSTER_ADMIN, 'cluster admin access');
}
