import type { RequestEvent } from '@sveltejs/kit';
import { generateCodeVerifier, generateState } from 'arctic';

import { getLocale } from '$lib/paraglide/runtime';
import { keycloak } from '$lib/server/keycloak';
import { keycloakUiLocale } from '$lib/server/keycloak-locale';
import { isSecure } from '$lib/server/session';

export async function GET(event: RequestEvent): Promise<Response> {
	// `.retry` marks a login restarted by the callback, so it restarts only once.
	const state = generateState() + (event.url.searchParams.has('retry') ? '.retry' : '');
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

	// Show the login page in the dashboard's language.
	const uiLocale = keycloakUiLocale(getLocale());
	if (uiLocale) url.searchParams.set('ui_locales', uiLocale);

	return new Response(null, {
		status: 307,
		headers: { Location: url.toString() }
	});
}
