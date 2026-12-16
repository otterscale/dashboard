import { redirect } from '@sveltejs/kit';

import { resolve } from '$app/paths';

import type { PageServerLoad } from './$types';

interface ListResponse {
	items?: { object?: { metadata?: { name?: string } } }[];
}

async function fetchFirstWorkspace(
	fetch: typeof globalThis.fetch,
	cluster: string,
	sub: string
): Promise<string | undefined> {
	const response = await fetch('/otterscale.resource.v1.ResourceService/List', {
		method: 'POST',
		headers: { 'x-proxy-target': 'api', 'Content-Type': 'application/json' },
		body: JSON.stringify({
			cluster,
			group: 'tenant.otterscale.io',
			version: 'v1alpha1',
			resource: 'workspaces',
			labelSelector: `user.otterscale.io/${sub}`
		})
	});
	if (!response.ok) return undefined;
	const { items } = (await response.json()) as ListResponse;
	return items?.[0]?.object?.metadata?.name;
}

export const load: PageServerLoad = async ({ parent, params, fetch }) => {
	const { licenseStatus, user } = await parent();
	if (licenseStatus.enforced && licenseStatus.state === 'missing') return;

	const { cluster } = params;
	let workspace: string | undefined;
	try {
		workspace = await fetchFirstWorkspace(fetch, cluster, user.sub);
	} catch (e) {
		console.error('Failed to look up a workspace for the license list:', e);
	}

	redirect(
		307,
		workspace
			? resolve('/(auth)/[cluster]/[workspace]/license', { cluster, workspace })
			: resolve('/(auth)/[cluster]/console', { cluster })
	);
};
