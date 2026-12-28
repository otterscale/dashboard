export type GrantName = string & { readonly __brand: 'GrantName' };

export const PLATFORM_ADMIN_GRANT = 'admin';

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
 * A name is a segment of a URL in Keycloak, where `..` names the client itself
 * and a gateway takes `/` and `\` for separators, and it is an HTTP header
 * towards a cluster, where a line break makes every request of its holders fail.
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

export function parseGrantName(name: string, reserved: readonly string[]): GrantName | null {
	return grantNameProblem(name, reserved) === null ? (name as GrantName) : null;
}

export function suggestGrantName(groupName: string): string {
	const name = groupName
		.replace(/[/\\\p{Cc}\p{Cs}]/gu, '-')
		.trim()
		.replace(/^\.{1,2}$/, '-');
	const free = name.startsWith(CLUSTER_GROUP_PREFIX)
		? `${CLUSTER_GROUP_PREFIX.slice(0, -1)}-${name.slice(CLUSTER_GROUP_PREFIX.length)}`
		: name;
	return [...free].slice(0, MAX_LENGTH).join('').trim();
}

export interface GroupRef {
	id: string;
	name: string;
	ou?: string;
	hasSubgroups?: true;
	missing?: { daysLeft?: number };
}

export interface Grant {
	name: GrantName;
	groups: GroupRef[];
}

export interface GrantUse {
	kind: 'workspace' | 'cluster-admin' | 'cluster-binding' | 'binding';
	name: string;
}

export interface Unchecked {
	resource: string;
	reason: string;
}

export type ClusterUse =
	| { cluster: string; state: 'unused' }
	| { cluster: string; state: 'used'; by: GrantUse[]; unchecked?: Unchecked[] }
	| { cluster: string; state: 'unknown'; unchecked: Unchecked[] };

export const USE_FORBIDDEN = 'forbidden';

export function sameUse(a: readonly ClusterUse[], b: readonly ClusterUse[]): boolean {
	const key = (uses: readonly ClusterUse[]) => JSON.stringify(uses.map(useKey).sort());
	return key(a) === key(b);
}

function useKey(use: ClusterUse): string {
	if (use.state === 'unused') return JSON.stringify([use.cluster, use.state]);
	const by = use.state === 'used' ? use.by.map(({ kind, name }) => `${kind}:${name}`).sort() : [];
	const unchecked = use.unchecked?.map(({ resource }) => resource).sort() ?? [];
	return JSON.stringify([use.cluster, use.state, by, unchecked]);
}

export type GrantRefusal =
	| { code: 'signed_out' | 'not_platform_admin' | 'revoked' }
	| { code: 'not_found' | 'group_not_found' | 'duplicate' | 'answer_lost' }
	| { code: 'name'; problem: GrantNameProblem }
	| { code: 'in_use'; uses: ClusterUse[] }
	| { code: 'confirm'; uses: ClusterUse[] }
	| { code: 'invalid' | 'failed'; message: string };

/** A group whose grant was not changed. */
export interface GroupFailure {
	id: string;
	refusal: GrantRefusal;
}
