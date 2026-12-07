import type { RequestEvent } from '@sveltejs/kit';
import { generateCodeVerifier, generateState } from 'arctic';

import { getLocale } from '$lib/paraglide/runtime';
import { keycloak } from '$lib/server/keycloak';
import { keycloakUiLocale } from '$lib/server/keycloak-locale';
import { isSecure } from '$lib/server/session';

export async function GET(event: RequestEvent): Promise<Response> {
	const state = generateState();
	const codeVerifier = generateCodeVerifier();

	event.cookies.set('OS_STATE', state, {
		httpOnly: true,
		maxAge: 60 * 10, // 10 minutes
		path: '/',
		sameSite: 'lax' as const,
		secure: isSecure()
	});

	event.cookies.set('OS_CODE_VERIFIER', codeVerifier, {
		httpOnly: true,
		maxAge: 60 * 10, // 10 minutes
		path: '/',
		sameSite: 'lax' as const,
		secure: isSecure()
	});

	const url = keycloak.createAuthorizationURL(state, codeVerifier, ['openid', 'profile', 'email']);

	// Ask Keycloak to show the login page in the dashboard's language. A language the
	// user picked on the login page itself still wins: Keycloak remembers that choice
	// and ranks it above this parameter.
	const uiLocale = keycloakUiLocale(getLocale());
	if (uiLocale) url.searchParams.set('ui_locales', uiLocale);

	return new Response(null, {
		status: 307,
		headers: { Location: url.toString() }
	});
}
