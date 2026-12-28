import { describe, expect, it } from 'vitest';

import {
	supportsGroups,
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

const amy = { sub: 'amy', grants: ['ml-dev', 'qa'] };
const owner = { subject: 'owner', role: 'admin' };

describe('workspaceRole', () => {
	it('is null without a personal role or a grant that has one', () => {
		expect(workspaceRole(workspace('w', [owner]), amy)).toBeNull();
		expect(
			workspaceRole(workspace('w', [owner], [{ subject: 'sales', role: 'admin' }]), amy)
		).toBeNull();
	});

	it('comes from a grant alone', () => {
		const w = workspace('w', [owner], [{ subject: 'ml-dev', role: 'edit' }]);
		expect(workspaceRole(w, amy)).toBe('edit');
	});

	it.each([
		['view', ['edit'], 'edit'],
		['admin', ['view'], 'admin'],
		['view', ['edit', 'admin'], 'admin'],
		['edit', ['view', 'edit'], 'edit']
	])('takes the higher of %s in person and %s through grants', (own, viaGrants, expected) => {
		const groups = viaGrants.map((role, i) => ({ subject: amy.grants[i], role }));
		const w = workspace('w', [owner, { subject: 'amy', role: own }], groups);
		expect(workspaceRole(w, amy)).toBe(expected);
	});

	it('matches names exactly: neither the prefixed name nor a user ID is a grant', () => {
		const w = workspace(
			'w',
			[owner, { subject: 'ml-dev', role: 'admin' }],
			[
				{ subject: 'oidc:ml-dev', role: 'admin' },
				{ subject: 'ML-dev', role: 'admin' },
				{ subject: 'amy', role: 'admin' }
			]
		);
		expect(workspaceRole(w, amy)).toBeNull();
	});

	it('drops with the grant', () => {
		const w = workspace(
			'w',
			[owner, { subject: 'amy', role: 'view' }],
			[{ subject: 'ml-dev', role: 'admin' }]
		);
		expect(workspaceRole(w, amy)).toBe('admin');
		expect(workspaceRole(w, { ...amy, grants: [] })).toBe('view');
	});
});

describe('workspacesOf', () => {
	it('keeps those reached in person or through a grant, in order', () => {
		const all = [
			workspace('group', [owner], [{ subject: 'qa', role: 'view' }]),
			workspace('other', [owner]),
			workspace('own', [{ subject: 'amy', role: 'admin' }])
		];
		expect(workspacesOf(all, amy).map((w) => w.metadata?.name)).toEqual(['group', 'own']);
	});
});

describe('supportsGroups', () => {
	const schema = (spec: object) => ({ properties: { spec: { properties: spec } } });

	it('tells a tenant-operator with groups from one without', () => {
		const groups = { items: { properties: { subject: {}, role: {} } } };
		expect(supportsGroups(schema({ members: {}, groups }))).toBe(true);
		expect(supportsGroups(schema({ members: {} }))).toBe(false);
	});
});
