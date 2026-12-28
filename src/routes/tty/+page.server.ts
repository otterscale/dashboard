import { redirect } from '@sveltejs/kit';

import { resolve } from '$app/paths';
import { signedInUser } from '$lib/server/signed-in-user';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.session) {
		throw redirect(307, resolve('/'));
	}

	return {
		user: signedInUser(locals.session)
	};
};
