import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	KEYCLOAK_REALM_URL: 'https://sso.example.com/realms/otterscale',
	KEYCLOAK_CLIENT_ID: 'dashboard',
	KEYCLOAK_CLIENT_SECRET: 'secret'
}));

import type { Session } from '$lib/server/session';

import * as one from './[id]/+server';

const GROUP = '15c38de9-b223-4e78-9612-5865f6060e2f';
const OTHER = 'a92526b3-f13c-4e04-b03d-84ec57b6fe7d';
const member = { user: { sub: 'amy' }, tokenSet: { accessToken: 'user-token' } } as Session;

let all: typeof import('./+server');
let keycloak: (path: string) => Response;
let requests: { path: string; token: string | null }[];

beforeEach(async () => {
	vi.resetModules();
	all = await import('./+server');
	requests = [];
	const group = { id: GROUP, name: 'ml-squad', path: '/ml-squad' };
	keycloak = (path) => {
		if (path === '/groups') return Response.json([group]);
		if (path === `/groups/${GROUP}`) return Response.json(group);
		if (path === '/groups/count') return Response.json({ count: 1 });
		return new Response(null, { status: 404 });
	};
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
		const { pathname } = new URL(input);
		if (pathname.endsWith('/token')) return Response.json({ access_token: 'own-token' });
		const path = pathname.replace('/admin/realms/otterscale', '');
		requests.push({ path, token: new Headers(init.headers).get('Authorization') });
		return keycloak(path);
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const search = async (session: Session | null, text = '') =>
	all.GET({
		locals: { session },
		url: new URL(`https://dash.example.com/rest/groups?search=${text}`)
	} as Parameters<typeof all.GET>[0]);

const lookUp = async (session: Session | null, id: string) =>
	one.GET({ locals: { session }, params: { id } } as Parameters<typeof one.GET>[0]);

const refused = (status: number, message?: string) => ({
	status,
	...(message && { body: expect.objectContaining({ message }) })
});

describe('the groups', () => {
	it('can be read by everyone who is signed in, as the service account', async () => {
		const ref = { id: GROUP, name: 'ml-squad', ou: 'Keycloak' };
		expect(await (await lookUp(member, GROUP)).json()).toEqual(ref);
		expect(await (await search(member, 'SQUAD')).json()).toEqual({ groups: [ref], more: false });
		expect((await (await search(member, 'other')).json()).groups).toEqual([]);
		expect(new Set(requests.map(({ token }) => token))).toEqual(new Set(['Bearer own-token']));
	});

	it('are refused to everyone else, without asking Keycloak', async () => {
		await expect(search(null)).rejects.toMatchObject(refused(401));
		await expect(lookUp(null, GROUP)).rejects.toMatchObject(refused(401));
		expect(requests).toEqual([]);
	});

	it('cannot be changed', () => {
		expect([Object.keys(all), Object.keys(one)]).toEqual([['GET'], ['GET']]);
	});

	it.each([OTHER, 'count', `${GROUP}/children`, GROUP.toUpperCase(), '..'])(
		'have none with the id %j',
		async (id) => {
			await expect(lookUp(member, id)).rejects.toMatchObject(refused(404));
			expect(requests).toHaveLength(id === OTHER ? 1 : 0);
		}
	);

	it('are not reported as gone, or as an empty list, while Keycloak refuses', async () => {
		keycloak = () => new Response(null, { status: 403, statusText: 'Forbidden' });
		const why = "Keycloak answered 403 Forbidden to the dashboard's own service account";
		await expect(lookUp(member, GROUP)).rejects.toMatchObject(refused(502, why));
		await expect(search(member)).rejects.toMatchObject(refused(502, why));
	});
});
