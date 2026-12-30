import { decodeIdToken } from 'arctic';

import * as env from '$app/env/private';
import { isGroupId } from '$lib/groups';

import type { Session, User } from './session';

interface AccessTokenClaims {
	resource_access?: Record<string, { roles?: string[] }>;
	/** Holds the names of roles, too, for the image registry. */
	groups?: unknown;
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
		roles: claims.resource_access?.[env.KEYCLOAK_CLIENT_ID ?? '']?.roles ?? [],
		groups: Array.isArray(claims.groups) ? claims.groups.filter(isGroupId) : []
	};
}
