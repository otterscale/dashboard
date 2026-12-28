import { error, json } from '@sveltejs/kit';

import { userAccess } from '$lib/server/user-access';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url, fetch }) => {
	if (!locals.session) {
		error(401, 'Unauthorized');
	}
	const cluster = url.searchParams.get('cluster') || undefined;
	return json(await userAccess(fetch, locals.session, cluster));
};
