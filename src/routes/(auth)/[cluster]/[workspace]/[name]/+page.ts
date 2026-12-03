import { redirect } from '@sveltejs/kit';

import { resolve } from '$app/paths';

import type { PageLoad } from './$types';

// Resource details used to live here, where a resource named after a sibling
// page (operator, hub, registry, ...) was shadowed by that page. Old links to
// any other name still land on the details page.
export const load: PageLoad = ({ params, url }) => {
	redirect(
		307,
		resolve('/(auth)/[cluster]/[workspace]/resources/[name]', {
			cluster: params.cluster,
			workspace: params.workspace,
			name: params.name
		}) + url.search
	);
};
