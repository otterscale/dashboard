import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GroupRef } from '$lib/grants';

import { ask, explain, explainGroups } from './api';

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
