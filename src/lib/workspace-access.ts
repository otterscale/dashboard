import type { TenantOtterscaleIoV1Alpha1Workspace } from '@otterscale/types';
import lodash from 'lodash';
import { stringify } from 'yaml';

import type { User } from '$lib/server/session';

export interface WorkspaceGroup {
	subject: string;
	role: string;
}

export type Workspace = TenantOtterscaleIoV1Alpha1Workspace & {
	spec: { groups?: WorkspaceGroup[] };
};

const ROLES = ['view', 'edit', 'admin'];

type Who = Pick<User, 'sub' | 'grants'>;

export function workspaceRole(workspace: Workspace, user: Who): string | null {
	const { members = [], groups = [] } = workspace.spec ?? {};
	const roles = [
		...members.filter((member) => member.subject === user.sub),
		...groups.filter((group) => user.grants.includes(group.subject))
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

/** The steps both workspace forms share. */
export function workspaceSteps(workspaceSchema: object): string[] {
	return [
		'members',
		...(supportsGroups(workspaceSchema) ? ['groups'] : []),
		'network-isolation',
		'resource-quota',
		'review'
	];
}

export function setGroups(workspace: object, groups: WorkspaceGroup[]): void {
	if (groups.length > 0) lodash.set(workspace, ['spec', 'groups'], groups);
	else lodash.unset(workspace, ['spec', 'groups']);
}

/** Clusters read YAML 1.1, where a grant named `NO` or `1_000` is a string only in quotes. */
export function workspaceYaml(workspace: object): string {
	return stringify(workspace, { compat: 'yaml-1.1' });
}
