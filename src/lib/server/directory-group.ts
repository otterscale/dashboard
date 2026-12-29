import type { GroupRef } from '$lib/groups';

export interface KeycloakGroup {
	id: string;
	name: string;
	path?: string;
	subGroupCount?: number;
	attributes?: Record<string, string[]>;
}

export function groupRef(group: KeycloakGroup): GroupRef {
	const attribute = (name: string) => group.attributes?.[name]?.[0];
	const name = attribute('sAMAccountName') ?? attribute('cn');
	const dn = attribute('distinguishedName') ?? attribute('entryDN');
	const ou = dn ? location(dn) : name === undefined && keycloakPath(group);
	return {
		id: group.id,
		name: name ?? group.name,
		...(ou && { ou }),
		...(attribute('missing-since') && { missing: true })
	};
}

/** Keycloak's own groups are in no OU: this names Keycloak and the groups above. */
function keycloakPath({ name, path = '' }: KeycloakGroup): string {
	return `Keycloak${path.slice(0, -name.length - 1)}`;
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
