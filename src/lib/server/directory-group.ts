import type { GroupRef } from '$lib/grants';

export interface KeycloakGroup {
	id: string;
	name: string;
	path?: string;
	subGroupCount?: number;
	attributes?: Record<string, string[]>;
}

/**
 * Without `removalDays`, nothing removes a group that is missing in the directory.
 * One with subgroups always stays, because Keycloak would delete those with it.
 */
export function groupRef(group: KeycloakGroup, removalDays: number | null): GroupRef {
	const attribute = (name: string) => group.attributes?.[name]?.[0];
	const name = attribute('sAMAccountName') ?? attribute('cn');
	const dn = attribute('distinguishedName') ?? attribute('entryDN');
	const missingSince = attribute('missing-since');
	const ou = name === undefined ? parentPath(group) : dn && location(dn);
	return {
		id: group.id,
		name: name ?? group.name,
		...(ou && { ou }),
		...(group.subGroupCount && { hasSubgroups: true }),
		...(missingSince && {
			missing:
				removalDays === null || group.subGroupCount
					? {}
					: { daysLeft: daysLeft(missingSince, removalDays) }
		})
	};
}

function daysLeft(missingSince: string, removalDays: number): number {
	const days = Math.floor((Date.now() - Date.parse(`${missingSince}T00:00:00Z`)) / 86_400_000);
	return Math.max(0, removalDays - days);
}

function parentPath({ name, path = '' }: KeycloakGroup): string {
	return path.slice(1, Math.max(1, path.length - name.length - 1));
}

function location(dn: string): string {
	const parents = splitDn(dn).slice(1);
	const domain = parents.filter(({ type }) => type === 'dc').map(({ value }) => value);
	const units = parents.filter(({ type }) => type !== 'dc').map(({ value }) => value);
	return [domain.join('.'), ...units.reverse()].filter(Boolean).join('/');
}

/** The parts of a distinguished name, unescaped as RFC 4514 says. */
function splitDn(dn: string): { type: string; value: string }[] {
	return (dn.match(/(?:\\.|[^,\\])+/gsu) ?? []).map((part) => {
		const at = part.indexOf('=');
		return { type: part.slice(0, at).trim().toLowerCase(), value: unescape(part.slice(at + 1)) };
	});
}

/** `\,` is a comma, and a run of `\E5\8C\97` is the UTF-8 of one or more characters. */
function unescape(value: string): string {
	return value
		.trim()
		.replace(/(?:\\[0-9a-f]{2})+/gi, (bytes) =>
			Buffer.from(bytes.replaceAll('\\', ''), 'hex').toString('utf8')
		)
		.replace(/\\(.)/gsu, '$1');
}
