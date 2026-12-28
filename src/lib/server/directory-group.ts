import type { GroupRef } from '$lib/grants';

/** A group as the Admin API gives it. */
export interface KeycloakGroup {
	id: string;
	name: string;
	/** The names from the top-level group down, each after a slash. */
	path?: string;
	subGroupCount?: number;
	attributes?: Record<string, string[]>;
}

/**
 * How people know a group. One that Keycloak took from a directory is named
 * after an ID there, and keeps what it is called in its attributes: Active
 * Directory's sAMAccountName and distinguishedName, or OpenLDAP's cn and
 * entryDN. Any other group is Keycloak's own.
 */
export function groupRef(group: KeycloakGroup): GroupRef {
	const attribute = (name: string) => group.attributes?.[name]?.[0];
	const name = attribute('sAMAccountName') ?? attribute('cn');
	const dn = attribute('distinguishedName') ?? attribute('entryDN');
	const missingSince = attribute('missing-since');
	const ou = name === undefined ? parentPath(group) : dn && location(dn);
	return {
		id: group.id,
		name: name ?? group.name,
		...(ou && { ou }),
		...(missingSince && { missingSince })
	};
}

function parentPath({ name, path = '' }: KeycloakGroup): string {
	return path.slice(1, Math.max(1, path.length - name.length - 1));
}

/**
 * Where an entry is, from the top down: "corp.example.com/Taipei/Groups" for
 * "CN=qa,OU=Groups,OU=Taipei,DC=corp,DC=example,DC=com".
 */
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
