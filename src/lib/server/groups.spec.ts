import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	KEYCLOAK_REALM_URL: 'https://sso.example.com/realms/otterscale',
	KEYCLOAK_CLIENT_ID: 'dashboard',
	KEYCLOAK_CLIENT_SECRET: 'secret'
}));

import { getGroup } from './groups';

const ADMIN = '/admin/realms/otterscale';

let answers: Record<string, () => Response>;
let requests: string[];

beforeEach(() => {
	requests = [];
	answers = {
		'POST /realms/otterscale/protocol/openid-connect/token': () =>
			Response.json({ access_token: 'own-token' })
	};
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
		const url = new URL(input);
		const request = `${init.method ?? 'GET'} ${url.pathname}${url.search}`;
		requests.push(request);
		return answers[request]?.() ?? new Response('no such answer', { status: 404 });
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('getGroup', () => {
	it('is null for a group that is gone, but not while Keycloak fails', async () => {
		expect(await getGroup('1')).toBeNull();

		answers[`GET ${ADMIN}/groups/1`] = () => new Response(null, { status: 500 });
		await expect(getGroup('1')).rejects.toThrow('Keycloak answered 500');
	});

	it('has the current name', async () => {
		const group = { id: '1', name: 'x', attributes: { sAMAccountName: ['ml-squad'] } };
		answers[`GET ${ADMIN}/groups/1`] = () => Response.json(group);
		expect(await getGroup('1')).toEqual({ id: '1', name: 'ml-squad' });

		group.attributes.sAMAccountName = ['ml-team'];
		expect((await getGroup('1'))?.name).toBe('ml-team');
	});
});

describe('searchGroups', () => {
	const page = 'first=0&max=500&briefRepresentation=false';
	let searchGroups: typeof import('./groups').searchGroups;
	const found = async (text: string) => (await searchGroups(text)).groups.map(({ name }) => name);

	beforeEach(async () => {
		vi.resetModules();
		({ searchGroups } = await import('./groups'));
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
		expect(await found(' qa ')).toEqual(['QA', 'QA-hc']);
		expect(await found('hsinchu')).toEqual(['QA-hc']);
		expect(await found('keycloak')).toEqual(['ops', 'teams']);
		expect(await found('==')).toEqual([]);
		expect(requests.filter((request) => request.includes('/groups?'))).toHaveLength(1);

		top.push({ id: '6', name: 'new', path: '/new', subGroupCount: 0 });
		vi.advanceTimersByTime(61_000);
		expect(await found('new')).toEqual([]);
		vi.useRealTimers();
		await vi.waitFor(async () => expect(await found('new')).toEqual(['new']));
	});

	it('reads the groups once for searches at the same time', async () => {
		answers[`GET ${ADMIN}/groups?${page}`] = () =>
			Response.json([
				{ id: '1', name: 'ops', path: '/ops' },
				{ id: '2', name: 'qa', path: '/qa' }
			]);
		expect(await Promise.all([found('ops'), found('')])).toEqual([['ops'], ['ops', 'qa']]);
		expect(requests.filter((request) => request.includes('/groups?'))).toHaveLength(1);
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
			groups: [{ id: '502', name: 'g502', ou: 'Keycloak' }],
			more: false
		});
		const all = await searchGroups('g');
		expect([all.groups.length, all.more]).toEqual([50, true]);
	});

	it('has a group once when another one appears between two pages', async () => {
		const top = Array.from({ length: 501 }, (_, i) => ({ id: `${i}`, name: `g${i}` }));
		answers[`GET ${ADMIN}/groups?${page}`] = () => {
			const first = Response.json(top.slice(0, 500));
			top.unshift({ id: 'new', name: 'a' });
			return first;
		};
		answers[`GET ${ADMIN}/groups?first=500&max=500&briefRepresentation=false`] = () =>
			Response.json(top.slice(500));
		expect(await found('g499')).toEqual(['g499']);
		expect(await found('g500')).toEqual(['g500']);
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
