import { describe, expect, it, vi } from 'vitest';

import type { Session } from './session';
import { signedInUser } from './signed-in-user';

vi.mock('$app/env/private', () => ({ KEYCLOAK_CLIENT_ID: 'otterscale-dashboard' }));

const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = (claims: object) => `${segment({ alg: 'RS256' })}.${segment(claims)}.sig`;

function session(accessToken: string, user: object = {}): Session {
	return {
		id: 's1',
		user: {
			sub: 'u1',
			username: 'amy',
			name: 'Amy',
			email: 'amy@example.com',
			picture: '',
			...user
		},
		tokenSet: {
			idToken: '',
			accessToken,
			refreshToken: '',
			accessTokenExpiresAt: new Date()
		},
		expiresAt: new Date()
	};
}

const withRoles = (roles: string[]) =>
	token({ resource_access: { 'otterscale-dashboard': { roles }, account: { roles: ['view'] } } });

describe('signedInUser', () => {
	it('follows the current token: a refreshed one changes the grants', () => {
		const signedIn = session(withRoles(['admin', 'ml-dev']));
		expect(signedInUser(signedIn).grants).toEqual(['admin', 'ml-dev']);

		signedIn.tokenSet.accessToken = withRoles(['ml-dev']);
		expect(signedInUser(signedIn).grants).toEqual(['ml-dev']);
	});

	it('ignores roles an earlier version stored in the session at login', () => {
		const old = session(withRoles([]), { roles: ['admin'] });
		expect(signedInUser(old)).toEqual({
			sub: 'u1',
			username: 'amy',
			name: 'Amy',
			email: 'amy@example.com',
			picture: '',
			grants: []
		});
	});

	it('takes no grant from another client or from the groups claim', () => {
		const other = token({
			resource_access: { account: { roles: ['admin'] } },
			groups: ['admin'],
			realm_access: { roles: ['admin'] }
		});
		expect(signedInUser(session(other)).grants).toEqual([]);
	});
});
