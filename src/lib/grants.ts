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
