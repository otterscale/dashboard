import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GroupRef } from '$lib/groups';
import { overwriteGetLocale } from '$lib/paraglide/runtime';
import { nameGroup } from '$lib/workspace-access';

import {
	findGroup,
	groupProblem,
	noneFound,
	offered,
	remember,
	searchGroups
} from './group-combobox';

const GROUP = '15c38de9-b223-4e78-9612-5865f6060e2f';
const server = vi.fn<typeof fetch>();
const { signal } = new AbortController();

// The form is in English in every language.
beforeEach(() => overwriteGetLocale(() => 'zh-hant'));
beforeEach(() => void vi.stubGlobal('fetch', server));
afterEach(() => {
	server.mockReset();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const failures: [string, () => Response, string][] = [
	['Keycloak', () => Response.json({ message: 'Could not reach it' }, { status: 502 }), 'reach it'],
	[
		'the gateway',
		() => new Response('<h1>', { status: 504, statusText: 'Timeout' }),
		'504 Timeout'
	],
	[
		'the login',
		() => Response.json({ message: 'no' }, { status: 401 }),
		'You are signed out. Sign in again.'
	],
	[
		'the network',
		() => {
			throw new TypeError('Failed to fetch');
		},
		'Failed to fetch'
	],
	['the JSON', () => new Response('<h1>'), 'not valid JSON']
];

describe('the groups to choose from', () => {
	it('are found by the text as it was typed', async () => {
		const found = { groups: [{ id: GROUP, name: 'R&D' }], more: false };
		server.mockResolvedValue(Response.json(found));
		expect(await searchGroups('R&D #1', signal)).toEqual(found);
		expect(server).toHaveBeenCalledWith('/rest/groups?search=R%26D%20%231', { signal });
	});

	it.each(failures)('are not just empty when %s fails, but say why', async (_, answer, why) => {
		server.mockImplementation(async () => answer());
		await expect(searchGroups('', signal)).rejects.toThrow(why);
	});

	it('leave out the groups of other rows, not the one of the row itself', () => {
		const [own, other, free] = ['own', 'other', 'free'].map((id) => ({ id, name: id }));
		const taken = ['own', 'other', undefined];
		expect(offered([own, other, free], 'own', taken)).toEqual([own, free]);
		expect(offered([own, other, free], undefined, taken)).toEqual([free]);
	});

	it('are none only when no more groups match than those shown', () => {
		const choices = offered([{ id: 'other', name: 'other' }], undefined, ['other']);
		expect(noneFound(choices, false)).toBe(true);
		expect(noneFound(choices, true)).toBe(false);
		expect(noneFound([{ id: 'free', name: 'free' }], false)).toBe(false);
	});
});

describe('a group that a workspace has', () => {
	const stored = [{ subject: GROUP, name: 'stored', role: 'view' }];

	it('gets its current name', async () => {
		server.mockResolvedValue(Response.json({ id: GROUP, name: 'ml-squad' }));
		const group = await findGroup(GROUP);
		expect(group).toEqual({ id: GROUP, name: 'ml-squad' });
		expect(server).toHaveBeenCalledWith(`/rest/groups/${GROUP}`);
		expect(nameGroup(stored, group)).toEqual([{ ...stored[0], name: 'ml-squad' }]);
	});

	it('keeps the stored name and is marked when it is gone', async () => {
		server.mockResolvedValue(Response.json({ message: 'Group not found' }, { status: 404 }));
		const group = await findGroup(GROUP);
		expect(group).toBeNull();
		expect(groupProblem(group)).toBe('This group no longer exists.');
		expect(nameGroup(stored, group)).toBeNull();
	});

	it.each(failures)(
		'keeps the stored name and is not marked when %s fails, and the log says why',
		async (_, answer, why) => {
			const log = vi.spyOn(console, 'error').mockImplementation(() => {});
			server.mockImplementation(async () => answer());
			const group = await findGroup(GROUP);
			expect(group).toBeUndefined();
			expect(groupProblem(group)).toBeUndefined();
			expect(nameGroup(stored, group)).toBeNull();
			expect(String(log.mock.lastCall?.[1])).toContain(why);
		}
	);

	it('is marked when it does not match the directory', () => {
		const group = { id: GROUP, name: 'ml-squad' };
		expect(groupProblem(group)).toBeUndefined();
		expect(groupProblem({ ...group, missing: true })).toBe(
			'Does not match the directory. Members may have no access.'
		);
	});

	it('stays marked after a later lookup that failed, not after one that found it', () => {
		const known = new Map<string, GroupRef | null>();
		const problem = () => groupProblem(known.get(GROUP));
		remember(known, GROUP, undefined);
		expect(problem()).toBeUndefined();

		remember(known, GROUP, { id: GROUP, name: 'ml-squad', missing: true });
		remember(known, GROUP, undefined);
		expect(problem()).toBe('Does not match the directory. Members may have no access.');

		remember(known, GROUP, null);
		remember(known, GROUP, undefined);
		expect(problem()).toBe('This group no longer exists.');

		remember(known, GROUP, { id: GROUP, name: 'ml-squad' });
		expect(problem()).toBeUndefined();
	});
});
