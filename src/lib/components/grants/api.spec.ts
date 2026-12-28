import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GroupRef } from '$lib/grants';
import { m } from '$lib/messages';

import { ask, explain, explainGroups, explainUnchecked } from './api';

afterEach(() => void vi.unstubAllGlobals());

describe('ask', () => {
	it('gives the status when a gateway answers in place of the dashboard', async () => {
		const page = new Response('<h1>no upstream</h1>', { status: 503, statusText: 'Unavailable' });
		vi.stubGlobal('fetch', async () => page);
		expect(await ask('/rest/grants')).toEqual({
			ok: false,
			refusal: { code: 'failed', message: '503 Unavailable' }
		});
	});
});

describe('explainGroups', () => {
	it('names the groups under each reason', () => {
		const groups: GroupRef[] = ['QA', 'Ops', 'Dev'].map((name, i) => ({ id: `${i}`, name }));
		const lines = explainGroups(
			[
				{ id: '0', refusal: { code: 'revoked' } },
				{ id: '1', refusal: { code: 'group_not_found' } },
				{ id: '2', refusal: { code: 'revoked' } }
			],
			groups
		).split('\n');
		expect(lines).toEqual([
			`QA, Dev: ${explain({ code: 'revoked' })}`,
			`Ops: ${explain({ code: 'group_not_found' })}`
		]);
	});
});

describe('explainUnchecked', () => {
	it('names what could not be listed under each reason', () => {
		expect(
			explainUnchecked([
				{ resource: 'workspaces', reason: 'forbidden' },
				{ resource: 'clusterrolebindings', reason: '502 Bad Gateway' },
				{ resource: 'rolebindings', reason: 'forbidden' }
			])
		).toEqual([
			m.grants_use_unknown({
				resources: 'workspaces, rolebindings',
				reason: m.grants_use_forbidden()
			}),
			m.grants_use_unknown({ resources: 'clusterrolebindings', reason: '502 Bad Gateway' })
		]);
	});
});
