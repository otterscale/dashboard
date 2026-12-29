import { decodeIdToken } from 'arctic';

import * as env from '$app/env/private';

import type { Session, User } from './session';

interface AccessTokenClaims {
	resource_access?: Record<string, { roles?: string[] }>;
}

export function signedInUser(session: Session): User {
	const { sub, username, name, email, picture } = session.user;
	const claims = decodeIdToken(session.tokenSet.accessToken) as AccessTokenClaims;
	return {
		sub,
		username,
		name,
		email,
		picture,
		roles: claims.resource_access?.[env.KEYCLOAK_CLIENT_ID ?? '']?.roles ?? []
	};
}
