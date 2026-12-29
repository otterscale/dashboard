import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import {
	nameGroup,
	setGroups,
	supportsGroups,
	takenGroups,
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

describe('the workspace forms', () => {
	const schema = (spec: object) => ({ properties: { spec: { properties: spec } } });

	it('have a step for groups only with a tenant-operator that knows them', () => {
		const groups = { items: { properties: { subject: {}, role: {}, name: {} } } };
		const current = schema({ members: {}, groups });
		expect(supportsGroups(current)).toBe(true);
		const [first, ...others] = ['members', 'network-isolation', 'resource-quota', 'review'];
		expect(workspaceSteps(current)).toEqual([first, 'groups', ...others]);

		const older = schema({ members: {} });
		expect(supportsGroups(older)).toBe(false);
		expect(workspaceSteps(older)).toEqual([first, ...others]);
	});

	it('send the groups that were chosen, and none once all are removed', () => {
		const edited = workspace('w', [owner], [{ subject: QA, name: 'qa', role: 'view' }]);
		const sent = () => parse(workspaceYaml(edited)).spec;
		setGroups(edited, [
			{ subject: ML, name: 'ml-squad', role: 'edit' },
			{ subject: QA, name: undefined, role: 'view' }
		]);
		expect(sent().groups).toEqual([
			{ subject: ML, name: 'ml-squad', role: 'edit' },
			{ subject: QA, role: 'view' }
		]);

		setGroups(edited, []);
		expect(sent()).toEqual({ namespace: 'w', members: [owner] });
	});

	it('name the group with the id, and keep every other row and its role', () => {
		const rows = [
			{ subject: ML, name: 'before', role: 'edit' },
			{ subject: QA, name: 'qa', role: 'view' },
			{},
			{ role: 'admin' }
		];
		expect(nameGroup(rows, { id: ML, name: 'after' })).toEqual([
			{ subject: ML, name: 'after', role: 'edit' },
			...rows.slice(1)
		]);
	});

	it('leave the rows alone when a name is unchanged or the group was picked away', () => {
		const rows = [{ subject: ML, name: 'ml-squad', role: 'edit' }, {}];
		expect(nameGroup(rows, { id: ML, name: 'ml-squad' })).toBeNull();
		expect(nameGroup(rows, { id: SALES, name: 'sales' })).toBeNull();
	});

	it('take the groups of all rows, also of one without a role', () => {
		expect(takenGroups([{ subject: ML, role: 'edit' }, {}, { subject: QA }])).toEqual([
			ML,
			undefined,
			QA
		]);
	});

	it.each([
		...['NO', 'on', 'y', '~', 'null', '1_000', '0777', '12:30', '2026-12-28'],
		...['0X1F', '0O17', '0B1', '1e3_0', 'a\u2028b', '儲存 #1', 'R&D "x" \\d']
	])('send the name %j as a text, whatever a cluster takes for something else', (name) => {
		const groups = [{ subject: ML, name, role: 'view' }];
		const yaml = workspaceYaml(workspace('w', [owner], groups));
		expect(yaml).toContain(`name: ${JSON.stringify(name)}\n`);
		expect(parse(yaml).spec.groups).toEqual(groups);
	});

	it('keep a label whose key is a boolean to a cluster', () => {
		const labels = { on: '1', team: 'no' };
		const yaml = workspaceYaml({ metadata: { labels } });
		expect(parse(yaml, { version: '1.1' }).metadata.labels).toEqual(labels);
		expect(yaml).toContain('team: "no"');
	});
});
