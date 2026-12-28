import { error, json } from '@sveltejs/kit';

import { listGrantNames } from '$lib/server/grants';
import { refuse } from '$lib/server/platform-admin';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) return refuse(401, { code: 'signed_out' });

	try {
		return json(await listGrantNames());
	} catch (e) {
		console.error('GET /rest/grant-names failed', e);
		error(502, e instanceof Error ? e.message : 'Failed to list the grants');
	}
};
