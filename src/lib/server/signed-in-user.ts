import { decodeIdToken } from 'arctic';

import * as env from '$app/env/private';

import type { Session, User } from './session';

interface AccessTokenClaims {
	resource_access?: Record<string, { roles?: string[] }>;
}

function grantsInToken(accessToken: string): string[] {
	const claims = decodeIdToken(accessToken) as AccessTokenClaims;
	return claims.resource_access?.[env.KEYCLOAK_CLIENT_ID ?? '']?.roles ?? [];
}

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
