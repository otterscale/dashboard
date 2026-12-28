import { error } from '@sveltejs/kit';

import { m } from '$lib/messages';
import { isPlatformAdmin } from '$lib/server/platform-admin';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!locals.session || !isPlatformAdmin(locals.session)) {
		error(403, m.grants_not_platform_admin());
	}
};
