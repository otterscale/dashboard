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

const ML = '15c38de9-b223-4e78-9612-5865f6060e2f';
const QA = 'a92526b3-f13c-4e04-b03d-84ec57b6fe7d';

const withRoles = (roles: string[]) =>
	token({ resource_access: { 'otterscale-dashboard': { roles }, account: { roles: ['view'] } } });

describe('signedInUser', () => {
	it('follows the current token: a refreshed one changes the roles', () => {
		const signedIn = session(withRoles(['admin', 'operator']));
		expect(signedInUser(signedIn).roles).toEqual(['admin', 'operator']);

		signedIn.tokenSet.accessToken = withRoles(['operator']);
		expect(signedInUser(signedIn).roles).toEqual(['operator']);
	});

	it('ignores roles an earlier version stored in the session at login', () => {
		const old = session(withRoles([]), { roles: ['admin'] });
		expect(signedInUser(old)).toEqual({
			sub: 'u1',
			username: 'amy',
			name: 'Amy',
			email: 'amy@example.com',
			picture: '',
			roles: [],
			groups: []
		});
	});

	it('takes no role from another client or from another claim', () => {
		const other = token({
			resource_access: { account: { roles: ['admin'] } },
			groups: ['admin'],
			realm_access: { roles: ['admin'] }
		});
		expect(signedInUser(session(other)).roles).toEqual([]);
	});

	it('follows the current token: a refreshed one changes the groups', () => {
		const signedIn = session(token({ groups: [ML, QA] }), { groups: ['from login'] });
		expect(signedInUser(signedIn).groups).toEqual([ML, QA]);

		signedIn.tokenSet.accessToken = token({ groups: [QA] });
		expect(signedInUser(signedIn).groups).toEqual([QA]);
	});

	it('never reads the groups of the ID token', () => {
		const signedIn = session(token({ groups: [QA] }));
		signedIn.tokenSet.idToken = token({ groups: [ML] });
		expect(signedInUser(signedIn).groups).toEqual([QA]);
	});

	it('takes only ids for groups, not the roles and names next to them', () => {
		const others = ['admin', 'harbor_admin', '/teams/ml', '', `/${ML}`, `${ML} `, `${ML}\n`];
		const groups = [...others, ML.toUpperCase(), 7, null, ML];
		expect(signedInUser(session(token({ groups })))).toMatchObject({ roles: [], groups: [ML] });
	});

	it.each([[{}], [{ groups: ML }], [{ groups: null }], [{ groups: { [ML]: true } }]])(
		'finds no group in a token with %j',
		(claims) => {
			expect(signedInUser(session(token(claims))).groups).toEqual([]);
		}
	);
});
