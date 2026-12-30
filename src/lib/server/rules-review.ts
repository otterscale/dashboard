export type ResourceRule = {
	verbs: string[];
	apiGroups?: string[];
	resources?: string[];
	resourceNames?: string[];
};

export type NonResourceRule = {
	verbs: string[];
	nonResourceURLs?: string[];
};

/** Mirrors authorization.k8s.io/v1 SelfSubjectRulesReviewStatus, minus evaluationError; resourceRules is guaranteed present. */
export type SelfSubjectRulesReviewStatus = {
	resourceRules: ResourceRule[];
	nonResourceRules?: NonResourceRule[];
	/** True when the authorizer could not enumerate every rule (Node / webhook / OPA), when evaluation partially failed, or when this lookup failed outright. Either way the rules are a lower bound, never the full set. */
	incomplete?: boolean;
};

type SelfSubjectRulesReviewResponse = {
	object?: {
		status?: {
			resourceRules?: ResourceRule[];
			nonResourceRules?: NonResourceRule[];
			incomplete?: boolean;
			evaluationError?: string;
		};
	};
};

/** What the signed-in user may do in the namespace. */
export async function reviewRules(
	svelteFetch: typeof fetch,
	cluster: string,
	namespace: string
): Promise<SelfSubjectRulesReviewStatus> {
	const response = await svelteFetch('/otterscale.resource.v1.ResourceService/Create', {
		method: 'POST',
		headers: { 'x-proxy-target': 'api', 'Content-Type': 'application/json' },
		body: JSON.stringify({
			cluster,
			group: 'authorization.k8s.io',
			version: 'v1',
			resource: 'selfsubjectrulesreviews',
			// btoa is ASCII-only, which is fine: namespace names are RFC 1123 labels.
			// Avoid Buffer, which is not guaranteed outside adapter-node.
			manifest: btoa(
				JSON.stringify({
					apiVersion: 'authorization.k8s.io/v1',
					kind: 'SelfSubjectRulesReview',
					spec: { namespace }
				})
			)
		})
	});
	if (!response.ok) {
		throw new Error(`Failed to retrieve permission rules: HTTP ${response.status}`);
	}

	const { object } = (await response.json()) as SelfSubjectRulesReviewResponse;
	const { incomplete, resourceRules, nonResourceRules, evaluationError } = object?.status ?? {};

	// If the backend only echoes the submitted manifest, status is undefined.
	// Do not treat that as zero permissions, or the UI locks itself out for no reason.
	if (!Array.isArray(resourceRules)) {
		throw new Error('SelfSubjectRulesReview response has no status');
	}

	return {
		resourceRules,
		nonResourceRules,
		// A partial evaluation failure still yields usable rules, but they are only a lower bound.
		incomplete: incomplete || Boolean(evaluationError)
	};
}
