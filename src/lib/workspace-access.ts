import type { TenantOtterscaleIoV1Alpha1Workspace } from '@otterscale/types';
import lodash from 'lodash';
import { stringify } from 'yaml';

import type { GroupRef } from '$lib/groups';
import type { User } from '$lib/server/session';

export interface WorkspaceGroup {
	subject: string;
	name?: string;
	role: string;
}

export type Workspace = TenantOtterscaleIoV1Alpha1Workspace & {
	spec: { groups?: WorkspaceGroup[] };
};

const ROLES = ['view', 'edit', 'admin'];

type Who = Pick<User, 'sub' | 'groups'>;

export function workspaceRole(workspace: Workspace, user: Who): string | null {
	const { members = [], groups = [] } = workspace.spec ?? {};
	const roles = [
		...members.filter((member) => member.subject === user.sub),
		...groups.filter((group) => user.groups.includes(group.subject))
	].map(({ role }) => role);
	if (roles.length === 0) return null;
	return roles.reduce((highest, role) =>
		ROLES.indexOf(role) > ROLES.indexOf(highest) ? role : highest
	);
}

export function workspacesOf(workspaces: Workspace[], user: Who): Workspace[] {
	return workspaces.filter((workspace) => workspaceRole(workspace, user) !== null);
}

export function supportsGroups(workspaceSchema: object): boolean {
	return lodash.has(workspaceSchema, 'properties.spec.properties.groups.items.properties.subject');
}

export function workspaceSteps(workspaceSchema: object): string[] {
	return [
		'members',
		...(supportsGroups(workspaceSchema) ? ['groups'] : []),
		'network-isolation',
		'resource-quota',
		'review'
	];
}

export function takenGroups(groups: Partial<WorkspaceGroup>[]): (string | undefined)[] {
	return groups.map((group) => group?.subject);
}

/** `null` when every row already has the current name. */
export function nameGroup(
	groups: Partial<WorkspaceGroup>[],
	current: GroupRef | null | undefined
): Partial<WorkspaceGroup>[] | null {
	if (!current) return null;
	const { id, name } = current;
	if (!groups.some((group) => group?.subject === id && group.name !== name)) return null;
	return groups.map((group) => (group?.subject === id ? { ...group, name } : group));
}

export function setGroups(workspace: object, groups: WorkspaceGroup[]): void {
	if (groups.length > 0) lodash.set(workspace, ['spec', 'groups'], groups);
	else lodash.unset(workspace, ['spec', 'groups']);
}

/**
 * A cluster takes more plain words for numbers and booleans than `yaml` knows, `0X1F`
 * for one, so every text is quoted. `compat` is for the keys, which stay readable.
 */
export function workspaceYaml(workspace: object): string {
	return stringify(workspace, {
		defaultStringType: 'QUOTE_DOUBLE',
		defaultKeyType: 'PLAIN',
		compat: 'yaml-1.1'
	});
}
