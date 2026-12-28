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

	const cutOff = () => new Response('{"failed": [', { status: 200, statusText: 'OK' });

	it.each(['POST', 'PATCH'])(
		'does not say that a %s failed when its answer is lost',
		async (method) => {
			vi.stubGlobal('fetch', async () => cutOff());
			const answer = await ask('/rest/grants', { method, body: {} });
			expect(answer).toEqual({ ok: false, refusal: { code: 'answer_lost' } });
			expect(explain({ code: 'answer_lost' })).toBe(m.grants_answer_lost());
		}
	);

	it('says what is wrong with an answer it cannot read, not that its status is OK', async () => {
		vi.stubGlobal('fetch', async () => cutOff());
		const message = await cutOff()
			.json()
			.catch((e) => e.message);
		expect(await ask('/rest/grants')).toEqual({ ok: false, refusal: { code: 'failed', message } });
	});
});

describe('explainGroups', () => {
	it('names the groups under each reason, with the OU that tells them apart', () => {
		const groups: GroupRef[] = [
			{ id: '0', name: 'QA', ou: 'corp.example/TeamA' },
			{ id: '1', name: 'QA', ou: 'corp.example/TeamB' },
			{ id: '2', name: 'Ops' },
			{ id: '3', name: 'Dev' },
			{ id: '4', name: 'Web' }
		];
		const message = 'Keycloak answered 500';
		const lines = explainGroups(
			[
				{ id: '0', refusal: { code: 'revoked' } },
				{ id: '1', refusal: { code: 'group_not_found' } },
				{ id: '2', refusal: { code: 'revoked' } },
				{ id: '3', refusal: { code: 'failed', message } },
				{ id: '4', refusal: { code: 'failed', message } }
			],
			groups
		).split('\n');
		expect(lines).toEqual([
			`QA (corp.example/TeamA), Ops: ${m.grants_revoked()}`,
			`QA (corp.example/TeamB): ${m.grants_group_not_found()}`,
			`Dev, Web: ${m.grants_failed({ message })}`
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
