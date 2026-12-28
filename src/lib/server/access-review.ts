export type AccessReview = 'allowed' | 'denied' | 'unknown';

export interface ResourceAttributes {
	verb: string;
	group: string;
	resource: string;
	subresource?: string;
	namespace?: string;
	name?: string;
}

type AccessReviewResponse = { object?: { status?: { allowed?: boolean } } };

const ATTEMPTS = 2;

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

const CLUSTER_ADMIN: ResourceAttributes = { verb: '*', group: '*', resource: '*' };

export function checkClusterAdmin(
	svelteFetch: typeof fetch,
	cluster: string
): Promise<AccessReview> {
	return reviewAccess(svelteFetch, cluster, CLUSTER_ADMIN, 'cluster admin access');
}
