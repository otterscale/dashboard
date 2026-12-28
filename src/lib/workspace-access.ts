import type { TenantOtterscaleIoV1Alpha1Workspace } from '@otterscale/types';
import lodash from 'lodash';

import type { User } from '$lib/server/session';

/** A grant that a Workspace gives a role to. `subject` is its name, without the prefix it has in the cluster. */
export interface WorkspaceGroup {
	subject: string;
	role: string;
}

/** The published type has no `groups` yet, and a cluster with an older tenant-operator sends none. */
export type Workspace = TenantOtterscaleIoV1Alpha1Workspace & {
	spec: { groups?: WorkspaceGroup[] };
};

/** Lowest first. */
const ROLES = ['view', 'edit', 'admin'];

type Who = Pick<User, 'sub' | 'grants'>;

/**
 * The role `user` has in `workspace`: the highest of what they were given
 * personally and what each of their grants was given, or null when nobody gave
 * them one.
 */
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

/**
 * The workspaces `user` has a role in. Listing them is a comparison here and
 * not a label selector: the cluster labels a Workspace with its members only.
 */
export function workspacesOf(workspaces: Workspace[], user: Who): Workspace[] {
	return workspaces.filter((workspace) => workspaceRole(workspace, user) !== null);
}

/**
 * Whether a cluster's tenant-operator knows groups, by the schema of its
 * Workspace. An older one would drop them without a word.
 */
export function supportsGroups(workspaceSchema: object): boolean {
	return lodash.has(workspaceSchema, 'properties.spec.properties.groups.items.properties.subject');
}
