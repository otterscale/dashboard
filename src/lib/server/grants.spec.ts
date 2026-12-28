import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { env } = vi.hoisted(() => ({
	env: {
		KEYCLOAK_REALM_URL: 'https://sso.example.com/realms/otterscale',
		KEYCLOAK_CLIENT_ID: 'dashboard',
		KEYCLOAK_CLIENT_SECRET: 'secret',
		HARBOR_ADMIN_GRANT: 'registry_admin' as string | undefined,
		GROUP_REMOVAL_DAYS: '10' as string | undefined
	}
}));
vi.mock('$app/env/private', () => env);

import { listGrantNames, listGrants } from './grants';
import type { Session } from './session';

const ADMIN = '/admin/realms/otterscale';

let answers: Record<string, () => Response>;
let requests: { request: string; token: string | null; body: unknown }[];

const names = (...all: string[]) => Response.json(all.map((name) => ({ id: `id-${name}`, name })));

beforeEach(() => {
	env.HARBOR_ADMIN_GRANT = 'registry_admin';
	env.GROUP_REMOVAL_DAYS = '10';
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

describe('listGrants', () => {
	it('reads all the groups of a grant, as the signed-in user', async () => {
		const roleGroups = `${ADMIN}/clients/uuid/roles/dev/groups`;
		const groups = (count: number, from = 0) =>
			Response.json(
				Array.from({ length: count }, (_, i) => ({ id: `${from + i}`, name: `g${from + i}` }))
			);
		answers[`GET ${ADMIN}/clients/uuid/roles`] = () => names('dev');
		answers[`GET ${roleGroups}?first=0&max=100&briefRepresentation=false`] = () => groups(100);
		answers[`GET ${roleGroups}?first=100&max=100&briefRepresentation=false`] = () => groups(3, 100);

		const session = { tokenSet: { accessToken: 'user-token' } } as Session;
		const { grants } = await listGrants(session);
		expect(grants.map(({ name, groups }) => [name, groups.length])).toEqual([['dev', 103]]);
		const reads = requests.filter(({ request }) => request.includes('/roles'));
		expect(new Set(reads.map(({ token }) => token))).toEqual(new Set(['Bearer user-token']));
	});

	it('marks the groups whose subgroups get the grant too, and those that will be removed', async () => {
		const today = new Date().toISOString().slice(0, 10);
		answers[`GET ${ADMIN}/clients/uuid/roles`] = () => names('dev');
		answers[
			`GET ${ADMIN}/clients/uuid/roles/dev/groups?first=0&max=100&briefRepresentation=false`
		] = () =>
			Response.json([
				{ id: '1', name: 'teams', attributes: { 'missing-since': [today] } },
				{ id: '2', name: 'ops' },
				{ id: '3', name: 'removed meanwhile', attributes: { 'missing-since': [today] } }
			]);
		answers[`GET ${ADMIN}/groups/1`] = () => Response.json({ id: '1', subGroupCount: 1 });
		answers[`GET ${ADMIN}/groups/2`] = () => Response.json({ id: '2', subGroupCount: 0 });

		const session = { tokenSet: { accessToken: 'user-token' } } as Session;
		const missing = async () => (await listGrants(session)).grants[0].groups[1].missing;
		expect((await listGrants(session)).grants[0].groups).toEqual([
			{ id: '2', name: 'ops' },
			{ id: '3', name: 'removed meanwhile', missing: { daysLeft: 10 } },
			{ id: '1', name: 'teams', hasSubgroups: true, missing: {} }
		]);

		env.GROUP_REMOVAL_DAYS = '';
		expect(await missing()).toEqual({});
	});
});

describe('searchGroups', () => {
	const page = 'first=0&max=500&briefRepresentation=false';
	let searchGroups: typeof import('./grants').searchGroups;
	const found = async (text: string) => (await searchGroups(text)).groups.map(({ name }) => name);

	beforeEach(async () => {
		vi.resetModules();
		({ searchGroups } = await import('./grants'));
	});
	afterEach(() => void vi.useRealTimers());

	it('finds groups by what people call them, and reads the list again behind a stale one', async () => {
		vi.useFakeTimers();
		const directory = (id: string, name: string, dn: string) => ({
			id,
			name: `${id}==`,
			attributes: { sAMAccountName: [name], distinguishedName: [dn] }
		});
		const top = [
			directory('1', 'QA', 'CN=QA,OU=Taipei,DC=corp'),
			directory('2', 'QA-hc', 'CN=QA,OU=Hsinchu,DC=corp'),
			{ id: '3', name: 'teams', path: '/teams', subGroupCount: 1 },
			{ id: '4', name: 'otterscale-group-check', path: '/otterscale-group-check', subGroupCount: 1 }
		];
		answers[`GET ${ADMIN}/groups?${page}`] = () => Response.json(top);
		answers[`GET ${ADMIN}/groups/3/children?${page}`] = () =>
			Response.json([{ id: '5', name: 'ops', path: '/teams/ops' }]);

		expect(await found('')).toEqual(['ops', 'QA', 'QA-hc', 'teams']);
		expect(await found('qa')).toEqual(['QA', 'QA-hc']);
		expect(await found('hsinchu')).toEqual(['QA-hc']);
		expect(await found('==')).toEqual([]);
		expect(requests.filter(({ request }) => request.includes('/groups?'))).toHaveLength(1);

		top.push({ id: '6', name: 'new', path: '/new', subGroupCount: 0 });
		vi.advanceTimersByTime(61_000);
		expect(await found('new')).toEqual([]);
		vi.useRealTimers();
		await vi.waitFor(async () => expect(await found('new')).toEqual(['new']));
	});

	it('reads every page after a failure, and says when it shows only some matches', async () => {
		const groups = (from: number, count: number) =>
			Response.json(
				Array.from({ length: count }, (_, i) => ({ id: `${from + i}`, name: `g${from + i}` }))
			);
		answers[`GET ${ADMIN}/groups?${page}`] = () => new Response(null, { status: 500 });
		await expect(searchGroups('')).rejects.toThrow('Keycloak answered 500');

		answers[`GET ${ADMIN}/groups?${page}`] = () => groups(0, 500);
		answers[`GET ${ADMIN}/groups?first=500&max=500&briefRepresentation=false`] = () =>
			groups(500, 3);
		expect(await searchGroups('g502')).toEqual({
			groups: [{ id: '502', name: 'g502' }],
			more: false
		});
		const all = await searchGroups('g');
		expect([all.groups.length, all.more]).toEqual([50, true]);
	});

	it('uses an old list for ten minutes, then waits for a new one and reports its failure', async () => {
		vi.useFakeTimers();
		const old = [{ id: '1', name: 'old', path: '/old' }];
		answers[`GET ${ADMIN}/groups?${page}`] = () => Response.json(old);
		expect(await found('')).toEqual(['old']);

		answers[`GET ${ADMIN}/groups?${page}`] = () => new Response(null, { status: 500 });
		vi.advanceTimersByTime(599_000);
		expect(await found('')).toEqual(['old']);

		vi.advanceTimersByTime(1_000);
		await expect(searchGroups('')).rejects.toThrow('Keycloak answered 500');

		answers[`GET ${ADMIN}/groups?${page}`] = () =>
			Response.json([{ id: '2', name: 'new', path: '/new' }]);
		expect(await found('')).toEqual(['new']);
	});
});
