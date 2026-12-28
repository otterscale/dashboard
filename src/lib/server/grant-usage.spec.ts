import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GrantName } from '$lib/grants';

import { findGrantUse } from './grant-usage';

const group = (name: string) => [{ kind: 'Group', name }];
const AGENT = { 'app.kubernetes.io/name': 'otterscale-agent' };

function api(content: Record<string, object[]>, refused: string[] = []) {
	return (async (path: string, init: RequestInit) => {
		if (path.endsWith('/ListLinks')) return Response.json({ links: [{ cluster: 'c' }] });
		const { resource } = JSON.parse(init.body as string);
		if (refused.includes(resource)) {
			return Response.json({ code: 'permission_denied', message: 'no' }, { status: 403 });
		}
		return Response.json({ items: (content[resource] ?? []).map((object) => ({ object })) });
	}) as typeof fetch;
}

afterEach(() => vi.useRealTimers());

describe('findGrantUse', () => {
	it('tells workspaces, cluster administrators and bindings made by hand apart', async () => {
		const uses = await findGrantUse(
			api({
				workspaces: [
					{ metadata: { name: 'ml' }, spec: { groups: [{ subject: 'qa', role: 'view' }] } },
					{ metadata: { name: 'web' }, spec: { groups: [{ subject: 'QA', role: 'view' }] } }
				],
				clusterrolebindings: [
					{
						metadata: { name: 'otterscale-agent-cluster-admin', labels: AGENT },
						roleRef: { name: 'cluster-admin' },
						subjects: group('oidc:qa')
					},
					{ metadata: { name: 'by-hand' }, roleRef: { name: 'view' }, subjects: group('oidc:qa') },
					{
						metadata: { name: 'ops' },
						roleRef: { name: 'cluster-admin' },
						subjects: group('oidc:qa')
					},
					{ metadata: { name: 'bare' }, roleRef: { name: 'view' }, subjects: group('qa') },
					{
						metadata: { name: 'user' },
						roleRef: { name: 'view' },
						subjects: [{ kind: 'User', name: 'oidc:qa' }]
					},
					{ metadata: { name: 'nobody' }, roleRef: { name: 'view' } }
				],
				rolebindings: [
					{
						metadata: {
							name: 'workspace-role-binding-view',
							namespace: 'x1',
							ownerReferences: [{ kind: 'Workspace', name: 'ml' }]
						},
						subjects: group('oidc:qa')
					},
					{ metadata: { name: 'readers', namespace: 'x2' }, subjects: group('oidc:qa') }
				]
			}),
			'qa' as GrantName
		);
		expect(uses).toEqual([
			{
				cluster: 'c',
				state: 'used',
				by: [
					{ kind: 'workspace', name: 'ml' },
					{ kind: 'cluster-admin', name: 'otterscale-agent-cluster-admin' },
					{ kind: 'cluster-binding', name: 'by-hand' },
					{ kind: 'cluster-binding', name: 'ops' },
					{ kind: 'binding', name: 'x2/readers' }
				]
			}
		]);
	});

	it('says so when it could only check a part of a cluster', async () => {
		const bindings = ['clusterrolebindings', 'rolebindings'];
		const workspaces = [
			{ metadata: { name: 'ml' }, spec: { groups: [{ subject: 'qa', role: 'view' }] } }
		];
		expect(await findGrantUse(api({ workspaces }, bindings), 'qa' as GrantName)).toEqual([
			{
				cluster: 'c',
				state: 'used',
				by: [{ kind: 'workspace', name: 'ml' }],
				unchecked: 'forbidden'
			}
		]);
		expect(await findGrantUse(api({}, bindings), 'qa' as GrantName)).toEqual([
			{ cluster: 'c', state: 'unknown', reason: 'forbidden' }
		]);
	});

	it('gives up on a cluster that does not answer, without calling it unused', async () => {
		vi.useFakeTimers();
		const silent = ((path: string) =>
			path.endsWith('/ListLinks')
				? Promise.resolve(Response.json({ links: [{ cluster: 'c' }] }))
				: new Promise(() => {})) as typeof fetch;
		const uses = findGrantUse(silent, 'qa' as GrantName);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(await uses).toEqual([
			{
				cluster: 'c',
				state: 'unknown',
				reason: 'No answer to otterscale.resource.v1.ResourceService/List within 10 seconds'
			}
		]);
	});
});
