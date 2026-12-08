import { type RequestEvent } from '@sveltejs/kit';
import { decodeIdToken, type OAuth2Tokens } from 'arctic';

import { resolve } from '$app/paths';
import { env } from '$env/dynamic/private';
import { cookieMaxAge, cookieName as localeCookieName } from '$lib/paraglide/runtime';
import { keycloak } from '$lib/server/keycloak';
import { dashboardLocale, isNewKeycloakLocale } from '$lib/server/keycloak-locale';
import {
	createSession,
	generateSessionToken,
	isSecure,
	setSessionTokenCookie
} from '$lib/server/session';

// The `locale` claim seen at the previous sign-in from this browser.
const KEYCLOAK_LOCALE_COOKIE = 'OS_KEYCLOAK_LOCALE';

interface KeycloakIdTokenClaims {
	iss: string;
	sub: string;
	aud: string | string[];
	email?: string;
	name?: string;
	picture?: string;
	preferred_username?: string;
	locale?: string;
	resource_access?: {
		[key: string]: {
			roles?: string[];
		};
	};
	[key: string]: unknown;
}

function validateRequest(event: RequestEvent): { code: string; codeVerifier: string } | Response {
	const error = event.url.searchParams.get('error_description');
	if (error) {
		return new Response(`${error} <a href="${resolve('/')}">Back to home</a>`, {
			status: 400,
			headers: { 'Content-Type': 'text/html' }
		});
	}

	const code = event.url.searchParams.get('code');
	const state = event.url.searchParams.get('state');
	const storedState = event.cookies.get('OS_STATE') ?? null;
	const codeVerifier = event.cookies.get('OS_CODE_VERIFIER') ?? null;

	// The login cookies expired while the login page was open: start the login over, once.
	if (code && state && (!storedState || !codeVerifier) && !state.endsWith('.retry')) {
		return new Response(null, {
			status: 307,
			headers: { Location: `${resolve('/login')}?retry` }
		});
	}

	if (!code || !state || !storedState || !codeVerifier) {
		return new Response(`Missing required parameters. <a href="${resolve('/')}">Back to home</a>`, {
			status: 400,
			headers: { 'Content-Type': 'text/html' }
		});
	}

	if (state !== storedState) {
		return new Response(`Invalid state parameter. <a href="${resolve('/')}">Back to home</a>`, {
			status: 400,
			headers: { 'Content-Type': 'text/html' }
		});
	}

	return { code, codeVerifier };
}

// Switches the dashboard to the language the user picked on the login page.
function adoptLoginLocale(event: RequestEvent, claim: unknown): void {
	if (!isNewKeycloakLocale(claim, event.cookies.get(KEYCLOAK_LOCALE_COOKIE))) return;

	event.cookies.set(KEYCLOAK_LOCALE_COOKIE, claim, {
		httpOnly: true,
		maxAge: cookieMaxAge,
		path: '/',
		sameSite: 'lax' as const,
		secure: isSecure()
	});

	const locale = dashboardLocale(claim);
	if (!locale) return;

	// Not httpOnly: the client reads and writes Paraglide's locale cookie too.
	event.cookies.set(localeCookieName, locale, {
		httpOnly: false,
		maxAge: cookieMaxAge,
		path: '/',
		sameSite: 'lax' as const,
		secure: isSecure()
	});
}

function validateClaims(claims: KeycloakIdTokenClaims): Response | null {
	if (!env.KEYCLOAK_REALM_URL || !env.KEYCLOAK_CLIENT_ID) {
		return new Response('Server misconfiguration.', {
			status: 500
		});
	}

	if (claims.iss !== env.KEYCLOAK_REALM_URL) {
		return new Response('Invalid issuer.', {
			status: 400
		});
	}

	const audienceValid =
		claims.aud === env.KEYCLOAK_CLIENT_ID ||
		(Array.isArray(claims.aud) && claims.aud.includes(env.KEYCLOAK_CLIENT_ID));

	if (!audienceValid) {
		return new Response('Invalid audience.', {
			status: 400
		});
	}

	return null;
}

export async function GET(event: RequestEvent): Promise<Response> {
	const validation = validateRequest(event);
	if (validation instanceof Response) return validation;

	const { code, codeVerifier } = validation;

	let tokens: OAuth2Tokens;
	try {
		tokens = await keycloak.validateAuthorizationCode(code, codeVerifier);
	} catch {
		return new Response(`Invalid authorization code. <a href="${resolve('/')}">Back to home</a>`, {
			status: 400,
			headers: { 'Content-Type': 'text/html' }
		});
	}

	const claims = decodeIdToken(tokens.idToken()) as KeycloakIdTokenClaims;
	const claimsError = validateClaims(claims);
	if (claimsError) return claimsError;

	const token = generateSessionToken();
	const user = {
		sub: claims.sub,
		username: claims.preferred_username ?? '',
		name: claims.name ?? '',
		email: claims.email ?? '',
		picture: claims.picture ?? '',
		roles: claims.resource_access?.[env.KEYCLOAK_CLIENT_ID ?? '']?.roles ?? []
	};
	const tokenSet = {
		idToken: tokens.idToken(),
		accessToken: tokens.accessToken(),
		accessTokenExpiresAt: tokens.accessTokenExpiresAt(),
		refreshToken: tokens.refreshToken()
	};

	const session = await createSession(token, user, tokenSet);
	setSessionTokenCookie(event.cookies, token, session.expiresAt);
	adoptLoginLocale(event, claims.locale);

	return new Response(null, {
		status: 302,
		headers: { Location: resolve('/login/onboard') }
	});
}
