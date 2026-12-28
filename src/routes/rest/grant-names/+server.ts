import { error, json } from '@sveltejs/kit';

import { listGrantNames } from '$lib/server/grants';

import type { RequestHandler } from './$types';

/**
 * For the pickers. Names only: which groups hold a grant is for platform admins.
 * It is not below /rest/grants, where a grant of any name has its own path.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) {
		error(401, 'Unauthorized');
	}

	try {
		return json(await listGrantNames());
	} catch (e) {
		console.error('GET /rest/grant-names failed', e);
		error(502, e instanceof Error ? e.message : 'Failed to list the grants');
	}
};
