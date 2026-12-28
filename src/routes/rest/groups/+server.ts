import { json } from '@sveltejs/kit';

import { searchGroups } from '$lib/server/grants';
import { asPlatformAdmin } from '$lib/server/platform-admin';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url }) =>
	asPlatformAdmin(locals.session, async () =>
		json(await searchGroups(url.searchParams.get('search') ?? ''))
	);
