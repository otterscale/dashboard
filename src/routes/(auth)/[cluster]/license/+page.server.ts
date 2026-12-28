import { redirect } from '@sveltejs/kit';

import { resolve } from '$app/paths';
import { firstWorkspace } from '$lib/server/first-workspace';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, params, fetch }) => {
	const { licenseStatus, user } = await parent();
	if (licenseStatus.enforced && licenseStatus.state === 'missing') return;

	const { cluster } = params;
	let workspace: string | undefined;
	try {
		workspace = await firstWorkspace(fetch, cluster, user);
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
