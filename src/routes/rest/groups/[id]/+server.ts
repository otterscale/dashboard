import { error, json } from '@sveltejs/kit';

import { type GroupRef, isGroupId } from '$lib/groups';
import { getGroup } from '$lib/server/groups';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.session) {
		error(401, 'Unauthorized');
	}

	let group: GroupRef | null;
	try {
		group = isGroupId(params.id) ? await getGroup(params.id) : null;
	} catch (e) {
		console.error(`GET /rest/groups/${params.id} failed`, e);
		error(502, e instanceof Error ? e.message : 'Failed to fetch the group');
	}
	if (!group) {
		error(404, 'Group not found');
	}
	return json(group);
};
