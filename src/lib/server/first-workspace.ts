import { type Workspace, workspacesOf } from '$lib/workspace-access';

import type { User } from './session';

interface ListResponse {
	items?: { object?: Workspace }[];
}

/** The name of the first workspace on `cluster` that `user` has a role in, if any. */
export async function firstWorkspace(
	svelteFetch: typeof fetch,
	cluster: string,
	user: User
): Promise<string | undefined> {
	const response = await svelteFetch('/otterscale.resource.v1.ResourceService/List', {
		method: 'POST',
		headers: { 'x-proxy-target': 'api', 'Content-Type': 'application/json' },
		body: JSON.stringify({
			cluster,
			group: 'tenant.otterscale.io',
			version: 'v1alpha1',
			resource: 'workspaces'
		})
	});
	if (!response.ok) return undefined;

	const { items = [] } = (await response.json()) as ListResponse;
	const workspaces = items.flatMap(({ object }) => object ?? []);
	return workspacesOf(workspaces, user)[0]?.metadata?.name;
}
