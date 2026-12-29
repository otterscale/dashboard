import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { m } from '$lib/messages';

import { findGroup, groupProblem, searchGroups } from './group-combobox';

const GROUP = '15c38de9-b223-4e78-9612-5865f6060e2f';
const server = vi.fn<typeof fetch>();
const { signal } = new AbortController();

beforeEach(() => void vi.stubGlobal('fetch', server));
afterEach(() => {
	server.mockReset();
	vi.unstubAllGlobals();
});

const failures: [string, () => Response, string][] = [
	['Keycloak', () => Response.json({ message: 'Could not reach it' }, { status: 502 }), 'reach it'],
	[
		'the gateway',
		() => new Response('<h1>', { status: 504, statusText: 'Timeout' }),
		'504 Timeout'
	],
	['the login', () => Response.json({ message: 'no' }, { status: 401 }), m.groups_signed_out()]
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
});

describe('a group that a workspace has', () => {
	it('is known, known to be gone, or unknown with the reason', async () => {
		server.mockResolvedValue(Response.json({ id: GROUP, name: 'ml-squad' }));
		expect(await findGroup(GROUP)).toEqual({ id: GROUP, name: 'ml-squad' });
		expect(server).toHaveBeenCalledWith(`/rest/groups/${GROUP}`);

		server.mockResolvedValue(Response.json({ message: 'Group not found' }, { status: 404 }));
		expect(await findGroup(GROUP)).toBeNull();

		for (const [, answer, why] of failures) {
			server.mockResolvedValue(answer());
			await expect(findGroup(GROUP)).rejects.toThrow(why);
		}
	});

	it('is marked when it is gone or does not match the directory, not while unknown', () => {
		const group = { id: GROUP, name: 'ml-squad' };
		expect(groupProblem(group)).toBeUndefined();
		expect(groupProblem(undefined)).toBeUndefined();
		expect(groupProblem({ ...group, missing: true })).toBe(m.group_mismatch());
		expect(groupProblem(null)).toBe(m.group_gone());
	});
});
