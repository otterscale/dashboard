import { decodeIdToken } from 'arctic';

import * as env from '$app/env/private';

import type { Session, User } from './session';

interface AccessTokenClaims {
	resource_access?: Record<string, { roles?: string[] }>;
}

/**
 * The grants in an access token: the roles it carries of the dashboard's
 * Keycloak client. The API authorizes the same claim of the same token, so
 * what is shown matches what it allows.
 */
function grantsInToken(accessToken: string): string[] {
	const claims = decodeIdToken(accessToken) as AccessTokenClaims;
	return claims.resource_access?.[env.KEYCLOAK_CLIENT_ID ?? '']?.roles ?? [];
}

/**
 * Who is signed in and which grants they hold now. The grants come from the
 * current token on every call and are never stored: one given or taken away in
 * Keycloak counts from the next token on, without a new login.
 */
export function signedInUser(session: Session): User {
	const { sub, username, name, email, picture } = session.user;
	return {
		sub,
		username,
		name,
		email,
		picture,
		grants: grantsInToken(session.tokenSet.accessToken)
	};
}
