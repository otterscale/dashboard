import { redirect } from '@sveltejs/kit';

import * as env from '$app/env/private';
import * as publicEnv from '$app/env/public';
import { deleteSessionTokenCookie, invalidateSession } from '$lib/server/session';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies }) => {
	if (!locals.session) {
		throw redirect(302, '/');
	}

	await invalidateSession(locals.session.id);
	deleteSessionTokenCookie(cookies);

	const logoutUrl = new URL(`${env.KEYCLOAK_REALM_URL}/protocol/openid-connect/logout`);
	logoutUrl.searchParams.set('id_token_hint', locals.session.tokenSet.idToken);
	logoutUrl.searchParams.set('post_logout_redirect_uri', publicEnv.PUBLIC_WEB_URL ?? '');

	// Keycloak is another origin, which SvelteKit 3 redirects to only when told it may.
	throw redirect(302, logoutUrl.toString(), { external: [logoutUrl.origin] });
};
