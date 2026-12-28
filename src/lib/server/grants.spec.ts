import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { env } = vi.hoisted(() => ({
	env: {
		KEYCLOAK_REALM_URL: 'https://sso.example.com/realms/otterscale',
		KEYCLOAK_CLIENT_ID: 'dashboard',
		KEYCLOAK_CLIENT_SECRET: 'secret',
		HARBOR_ADMIN_GRANT: 'registry_admin' as string | undefined
	}
}));
vi.mock('$app/env/private', () => env);

import { listGrantNames } from './grants';

const ADMIN = '/admin/realms/otterscale';

/** Answers of Keycloak by "METHOD path", and the requests it got with whose token. */
let answers: Record<string, () => Response>;
let requests: { request: string; token: string | null; body: unknown }[];

const names = (...all: string[]) => Response.json(all.map((name) => ({ id: `id-${name}`, name })));

beforeEach(() => {
	env.HARBOR_ADMIN_GRANT = 'registry_admin';
	requests = [];
	answers = {
		'POST /realms/otterscale/protocol/openid-connect/token': () =>
			Response.json({ access_token: 'own-token' }),
		[`GET ${ADMIN}/clients?clientId=dashboard`]: () =>
			Response.json([{ id: 'uuid', clientId: 'dashboard' }]),
		[`GET ${ADMIN}/clients/uuid/roles`]: () => names('qa', 'admin', 'registry_admin', 'a/b', 'dev')
	};
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
		const url = new URL(input);
		const request = `${init.method ?? 'GET'} ${url.pathname}${url.search}`;
		requests.push({
			request,
			token: new Headers(init.headers).get('Authorization'),
			body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined
		});
		return answers[request]?.() ?? new Response('no such answer', { status: 404 });
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('listGrantNames', () => {
	it('leaves out the admin grants and names that cannot be used', async () => {
		expect(await listGrantNames()).toEqual(['dev', 'qa']);
		expect(requests.at(-1)?.token).toBe('Bearer own-token');
	});

	it('lists nothing before it knows which grant makes Harbor admins', async () => {
		env.HARBOR_ADMIN_GRANT = undefined;
		await expect(listGrantNames()).rejects.toThrow('HARBOR_ADMIN_GRANT is not configured');
	});

	it('fails when Keycloak does not show the client', async () => {
		answers[`GET ${ADMIN}/clients?clientId=dashboard`] = () => Response.json([]);
		await expect(listGrantNames()).rejects.toThrow('no client named "dashboard"');
	});
});
