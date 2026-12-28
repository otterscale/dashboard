import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import {
	setGroups,
	supportsGroups,
	type Workspace,
	type WorkspaceGroup,
	workspaceRole,
	workspacesOf,
	workspaceSteps,
	workspaceYaml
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

describe('the workspace forms', () => {
	const schema = (spec: object) => ({ properties: { spec: { properties: spec } } });

	it('have a step for groups only with a tenant-operator that knows them', () => {
		const groups = { items: { properties: { subject: {}, role: {} } } };
		const current = schema({ members: {}, groups });
		expect(supportsGroups(current)).toBe(true);
		const [first, ...others] = ['members', 'network-isolation', 'resource-quota', 'review'];
		expect(workspaceSteps(current)).toEqual([first, 'groups', ...others]);

		const older = schema({ members: {} });
		expect(supportsGroups(older)).toBe(false);
		expect(workspaceSteps(older)).toEqual([first, ...others]);
	});

	it('send the groups that were chosen, and none once all are removed', () => {
		const edited = workspace('w', [owner], [{ subject: 'qa', role: 'view' }]);
		const sent = () => parse(workspaceYaml(edited)).spec;
		setGroups(edited, [{ subject: 'ml-dev', role: 'edit' }]);
		expect(sent().groups).toEqual([{ subject: 'ml-dev', role: 'edit' }]);

		setGroups(edited, []);
		expect(sent()).toEqual({ namespace: 'w', members: [owner] });
	});

	it.each([
		...['NO', 'on', 'y', '~', 'null', '1_000', '0777', '12:30', '2026-12-28'],
		...['0X1F', '0O17', '0B1', '1e3_0', 'a\u2028b', '儲存 #1', 'R&D "x" \\d']
	])('send the grant %j as a text, whatever a cluster takes for something else', (subject) => {
		const groups = [{ subject, role: 'view' }];
		const yaml = workspaceYaml(workspace('w', [owner], groups));
		expect(yaml).toContain(`subject: ${JSON.stringify(subject)}\n`);
		expect(parse(yaml).spec.groups).toEqual(groups);
	});

	it('keep a label whose key is a boolean to a cluster', () => {
		const labels = { on: '1', team: 'no' };
		const yaml = workspaceYaml({ metadata: { labels } });
		expect(parse(yaml, { version: '1.1' }).metadata.labels).toEqual(labels);
		expect(yaml).toContain('team: "no"');
	});
});
