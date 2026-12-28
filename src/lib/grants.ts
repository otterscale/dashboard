/**
 * Grants: client roles of the dashboard's Keycloak client. Workspaces and
 * clusters name a grant, and Keycloak gives it to groups.
 */

/** A name that keeps the rules of `grantNameProblem`. */
export type GrantName = string & { readonly __brand: 'GrantName' };

/** The grant that makes its holders platform admins. */
export const PLATFORM_ADMIN_GRANT = 'admin';

/** What a cluster puts in front of a grant's name, and nowhere else. */
export const CLUSTER_GROUP_PREFIX = 'oidc:';

const MAX_LENGTH = 255;

export type GrantNameProblem =
	| 'empty'
	| 'too_long'
	| 'blank_ends'
	| 'prefix'
	| 'characters'
	| 'dots'
	| 'reserved';

/**
 * Why `name` cannot be a grant, or null when it can.
 *
 * The characters matter beyond looks. A name is a segment of a URL in Keycloak,
 * where `..` names the client itself and a gateway takes `/` and `\` for
 * separators, and it is an HTTP header towards a cluster, where a line break
 * makes every request of its holders fail.
 */
export function grantNameProblem(
	name: string,
	reserved: readonly string[]
): GrantNameProblem | null {
	if (name.trim() === '') return 'empty';
	if (name !== name.trim()) return 'blank_ends';
	if (/[/\\\p{Cc}\p{Cs}]/u.test(name)) return 'characters';
	if (name === '.' || name === '..') return 'dots';
	if (name.startsWith(CLUSTER_GROUP_PREFIX)) return 'prefix';
	if ([...name].length > MAX_LENGTH) return 'too_long';
	if (name === PLATFORM_ADMIN_GRANT || reserved.includes(name)) return 'reserved';
	return null;
}

/** `name` as a GrantName, or null when it breaks a rule. */
export function parseGrantName(name: string, reserved: readonly string[]): GrantName | null {
	return grantNameProblem(name, reserved) === null ? (name as GrantName) : null;
}

/**
 * A name for a new grant after the group it is for: what a name cannot contain
 * becomes `-`. The result can still be refused, as when the group is called
 * "admin".
 */
export function suggestGrantName(groupName: string): string {
	const name = groupName
		.replace(/[/\\\p{Cc}\p{Cs}]/gu, '-')
		.trim()
		.replace(/^oidc:/, 'oidc-')
		.replace(/^\.{1,2}$/, '-');
	return [...name].slice(0, MAX_LENGTH).join('').trim();
}

/** A Keycloak group, under the name people know it by. */
export interface GroupRef {
	id: string;
	name: string;
	/** Where it is: its OU in the directory, or the groups above it in Keycloak. */
	ou?: string;
	/** The UTC date, as YYYY-MM-DD, from which the directory no longer shows it. */
	missingSince?: string;
}

export interface Grant {
	name: GrantName;
	groups: GroupRef[];
}

/** For how long a group that is gone from the directory stays in Keycloak. */
const MISSING_DAYS = 30;

/** How many days are left until a missing group is removed; 0 when it is due. */
export function daysUntilRemoval(missingSince: string, now: Date): number {
	const days = Math.floor((now.getTime() - Date.parse(`${missingSince}T00:00:00Z`)) / 86_400_000);
	return Math.max(0, MISSING_DAYS - days);
}

/** `binding` is a role somebody bound by hand. */
export interface GrantUse {
	kind: 'workspace' | 'cluster-admin' | 'binding';
	name: string;
}

/** Whether one cluster still names a grant. `unknown` is never `unused`. */
export type ClusterUse =
	| { cluster: string; state: 'unused' }
	| { cluster: string; state: 'used'; by: GrantUse[] }
	| { cluster: string; state: 'unknown'; reason: string };

/** The reason of an `unknown` cluster where the caller may not look. */
export const USE_FORBIDDEN = 'forbidden';

/**
 * Whether two answers say the same about the same clusters. The wording of a
 * reason does not count: it can differ from one attempt to the next.
 */
export function sameUse(a: readonly ClusterUse[], b: readonly ClusterUse[]): boolean {
	const key = (uses: readonly ClusterUse[]) => JSON.stringify(uses.map(useKey).sort());
	return key(a) === key(b);
}

function useKey(use: ClusterUse): string {
	const by = use.state === 'used' ? use.by.map(({ kind, name }) => `${kind}:${name}`).sort() : [];
	return JSON.stringify([use.cluster, use.state, by]);
}

/** Why the dashboard refused to change a grant. */
export type GrantRefusal =
	| { code: 'signed_out' | 'not_platform_admin' | 'revoked' | 'not_found' | 'duplicate' }
	| { code: 'name'; problem: GrantNameProblem }
	/** Still used, so it cannot be deleted. */
	| { code: 'in_use'; uses: ClusterUse[] }
	/** What the person confirmed is not, or no longer, what the clusters say. */
	| { code: 'confirm'; uses: ClusterUse[] }
	| { code: 'invalid' | 'failed'; message: string };
