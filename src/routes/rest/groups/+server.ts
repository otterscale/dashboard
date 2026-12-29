import { error, json } from '@sveltejs/kit';

import { searchGroups } from '$lib/server/groups';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.session) {
		error(401, 'Unauthorized');
	}

	try {
		return json(await searchGroups(url.searchParams.get('search') ?? ''));
	} catch (e) {
		console.error('GET /rest/groups failed', e);
		error(502, e instanceof Error ? e.message : 'Failed to fetch groups');
	}
};
