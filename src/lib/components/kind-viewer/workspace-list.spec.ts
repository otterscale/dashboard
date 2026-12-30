import type { APIResource } from '@otterscale/api/resource/v1';
import { describe, expect, it } from 'vitest';

import type { Workspace } from '$lib/workspace-access';

import {
	getWorkspaceColumnDefinitions,
	getWorkspaceData,
	getWorkspaceDataSchemas,
	getWorkspaceUISchemas
} from './kind-viewer-columns/workspace';

const workspace = (groups?: object[]) =>
	({
		metadata: { name: 'team-a' },
		spec: {
			namespace: 'team-a',
			members: [{ subject: 'u1', role: 'admin', name: 'Ann' }],
			...(groups && { groups })
		}
	}) as unknown as Workspace;

function groupItems(object: Workspace) {
	const column = getWorkspaceColumnDefinitions(
		{} as APIResource,
		getWorkspaceUISchemas(),
		getWorkspaceDataSchemas()
	).find(({ id }) => id === 'Groups');
	const cell = column?.cell as (context: object) => { props: { metadata: { items: object[] } } };
	return cell({ column: { id: 'Groups' }, row: { original: getWorkspaceData(object) } }).props
		.metadata.items;
}

describe('the Groups column of the workspace list', () => {
	it('comes right after Members', () => {
		const ids = getWorkspaceColumnDefinitions(
			{} as APIResource,
			getWorkspaceUISchemas(),
			getWorkspaceDataSchemas()
		).map(({ id }) => id);
		expect(ids[ids.indexOf('Members') + 1]).toBe('Groups');
	});

	it('counts the groups and lists each with its role', () => {
		const object = workspace([
			{ subject: 'id-1', name: 'ml-team', role: 'edit' },
			{ subject: 'id-2', role: 'view' }
		]);
		expect(getWorkspaceData(object).Groups).toBe(2);
		expect(groupItems(object)).toEqual([
			{ title: 'ml-team', description: 'id-1', actions: 'edit' },
			{ title: 'id-2', description: 'id-2', actions: 'view' }
		]);
	});

	it('is 0 with an empty list when the workspace has no groups', () => {
		expect(getWorkspaceData(workspace()).Groups).toBe(0);
		expect(groupItems(workspace())).toEqual([]);
	});
});
