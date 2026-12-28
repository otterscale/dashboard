import type { TenantOtterscaleIoV1Alpha1Workspace } from '@otterscale/types';
import lodash from 'lodash';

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
