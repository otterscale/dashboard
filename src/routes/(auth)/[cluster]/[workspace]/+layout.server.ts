import { reviewRules, type SelfSubjectRulesReviewStatus } from '$lib/server/rules-review';

import type { LayoutServerLoad } from './$types';

type WorkspaceResponse = {
	object?: { spec?: { namespace?: string } };
};

/** Fail closed on data, open on meaning: no rules to act on, but flagged so the UI shows "unknown" rather than "denied". */
function unknownStatus(reason: string): SelfSubjectRulesReviewStatus {
	console.warn('[workspace] permissions unknown:', reason);
	return {
		resourceRules: [],
		nonResourceRules: [],
		incomplete: true
	};
}

export const load: LayoutServerLoad = async ({ params, fetch }) => {
	// Declared outside the try so the catch can still report the namespace if we got that far.
	let namespace = '';

	try {
		const workspaceResponse = await fetch('/otterscale.resource.v1.ResourceService/Get', {
			method: 'POST',
			headers: { 'x-proxy-target': 'api', 'Content-Type': 'application/json' },
			body: JSON.stringify({
				cluster: params.cluster,
				group: 'tenant.otterscale.io',
				version: 'v1alpha1',
				resource: 'workspaces',
				name: params.workspace
			})
		});

		if (!workspaceResponse.ok) {
			return {
				namespace,
				selfsubjectrulesreviewStatus: unknownStatus(
					`Failed to read workspace "${params.workspace}"`
				)
			};
		}

		const workspace = (await workspaceResponse.json()) as WorkspaceResponse;
		namespace = workspace.object?.spec?.namespace ?? '';

		if (!namespace) {
			return {
				namespace,
				selfsubjectrulesreviewStatus: unknownStatus(
					`Workspace "${params.workspace}" has no spec.namespace`
				)
			};
		}

		return {
			namespace,
			selfsubjectrulesreviewStatus: await reviewRules(fetch, params.cluster, namespace)
		};
	} catch (error) {
		console.error('[workspace] permission load failed:', error);
		return { namespace, selfsubjectrulesreviewStatus: unknownStatus('Permission lookup failed') };
	}
};
