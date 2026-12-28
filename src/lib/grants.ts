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
		.replace(/^oidc:/, 'oidc-')
		.replace(/^\.{1,2}$/, '-');
	return [...name].slice(0, MAX_LENGTH).join('').trim();
}

export interface GroupRef {
	id: string;
	name: string;
	ou?: string;
	missingSince?: string;
}

export interface Grant {
	name: GrantName;
	groups: GroupRef[];
}

const MISSING_DAYS = 30;

export function daysUntilRemoval(missingSince: string, now: Date): number {
	const days = Math.floor((now.getTime() - Date.parse(`${missingSince}T00:00:00Z`)) / 86_400_000);
	return Math.max(0, MISSING_DAYS - days);
}

export interface GrantUse {
	kind: 'workspace' | 'cluster-admin' | 'binding';
	name: string;
}

export type ClusterUse =
	| { cluster: string; state: 'unused' }
	| { cluster: string; state: 'used'; by: GrantUse[] }
	| { cluster: string; state: 'unknown'; reason: string };

export const USE_FORBIDDEN = 'forbidden';

export function sameUse(a: readonly ClusterUse[], b: readonly ClusterUse[]): boolean {
	const key = (uses: readonly ClusterUse[]) => JSON.stringify(uses.map(useKey).sort());
	return key(a) === key(b);
}

function useKey(use: ClusterUse): string {
	const by = use.state === 'used' ? use.by.map(({ kind, name }) => `${kind}:${name}`).sort() : [];
	return JSON.stringify([use.cluster, use.state, by]);
}

export type GrantRefusal =
	| { code: 'signed_out' | 'not_platform_admin' | 'revoked' | 'not_found' | 'duplicate' }
	| { code: 'name'; problem: GrantNameProblem }
	| { code: 'in_use'; uses: ClusterUse[] }
	| { code: 'confirm'; uses: ClusterUse[] }
	| { code: 'invalid' | 'failed'; message: string };
