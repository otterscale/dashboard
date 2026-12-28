import { redirect } from '@sveltejs/kit';

import { resolve } from '$app/paths';
import { firstWorkspace } from '$lib/server/first-workspace';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, fetch, params }) => {
	const { user } = await parent();
	const { cluster } = params;

	let workspace: string | undefined;

	try {
		workspace = await firstWorkspace(fetch, cluster, user);
	} catch (e) {
		console.error('Failed to fetch workspace:', e);
	}

	if (workspace) {
		redirect(
			307,
			resolve('/(auth)/[cluster]/[workspace]/dashboard/overview', { cluster, workspace })
		);
	}
};
