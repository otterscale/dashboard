import { describe, expect, it } from 'vitest';

import {
	type Workspace,
	type WorkspaceGroup,
	workspaceRole,
	workspacesOf
} from './workspace-access';

function workspace(
	name: string,
	members: { subject: string; role: string }[],
	groups?: WorkspaceGroup[]
): Workspace {
	return { metadata: { name }, spec: { namespace: name, members, groups } } as Workspace;
}

const ML = '15c38de9-b223-4e78-9612-5865f6060e2f';
const QA = 'a92526b3-f13c-4e04-b03d-84ec57b6fe7d';
const SALES = '5d0c7f0e-6a41-4c0b-9b7e-0f3c7f5b1a22';

const amy = { sub: 'amy', groups: [ML, QA] };
const owner = { subject: 'owner', role: 'admin' };

describe('workspaceRole', () => {
	it('is null without a personal role or a group that has one', () => {
		expect(workspaceRole(workspace('w', [owner]), amy)).toBeNull();
		expect(
			workspaceRole(workspace('w', [owner], [{ subject: SALES, role: 'admin' }]), amy)
		).toBeNull();
	});

	it('comes from a group alone', () => {
		const w = workspace('w', [owner], [{ subject: ML, role: 'edit' }]);
		expect(workspaceRole(w, amy)).toBe('edit');
	});

	it.each([
		['view', ['edit'], 'edit'],
		['admin', ['view'], 'admin'],
		['view', ['edit', 'admin'], 'admin'],
		['edit', ['view', 'edit'], 'edit']
	])('takes the higher of %s in person and %s through groups', (own, viaGroups, expected) => {
		const groups = viaGroups.map((role, i) => ({ subject: amy.groups[i], role }));
		const w = workspace('w', [owner, { subject: 'amy', role: own }], groups);
		expect(workspaceRole(w, amy)).toBe(expected);
	});

	it('goes by the id: neither the name of a group nor the id of a user makes a group', () => {
		const w = workspace(
			'w',
			[owner, { subject: ML, role: 'admin' }],
			[
				{ subject: SALES, name: ML, role: 'admin' },
				{ subject: 'amy', role: 'admin' }
			]
		);
		expect(workspaceRole(w, amy)).toBeNull();
	});

	it('drops with the group', () => {
		const w = workspace(
			'w',
			[owner, { subject: 'amy', role: 'view' }],
			[{ subject: ML, role: 'admin' }]
		);
		expect(workspaceRole(w, amy)).toBe('admin');
		expect(workspaceRole(w, { ...amy, groups: [] })).toBe('view');
	});
});

describe('workspacesOf', () => {
	it('keeps those reached in person or through a group, in order', () => {
		const all = [
			workspace('group', [owner], [{ subject: QA, role: 'view' }]),
			workspace('other', [owner]),
			workspace('own', [{ subject: 'amy', role: 'admin' }])
		];
		expect(workspacesOf(all, amy).map((w) => w.metadata?.name)).toEqual(['group', 'own']);
	});
});
