import * as env from '$app/env/private';
import {
	type Grant,
	type GrantName,
	type GroupFailure,
	type GroupRef,
	parseGrantName,
	PLATFORM_ADMIN_GRANT
} from '$lib/grants';

import { groupRef, type KeycloakGroup } from './directory-group';
import {
	asServiceAccount,
	asSignedInUser,
	type KeycloakAdmin,
	KeycloakError
} from './keycloak-admin';
import { refusalOf } from './platform-admin';
import type { Session } from './session';

interface Client {
	id: string;
	clientId: string;
}

interface Role {
	id: string;
	name: string;
}

const ROLE_GROUPS_PAGE = 100;

export function reservedGrants(): string[] {
	if (!env.HARBOR_ADMIN_GRANT) {
		throw new Error('HARBOR_ADMIN_GRANT is not configured');
	}
	return [PLATFORM_ADMIN_GRANT, env.HARBOR_ADMIN_GRANT];
}

function groupRefs(groups: KeycloakGroup[]): GroupRef[] {
	const days = Number.parseInt(env.GROUP_REMOVAL_DAYS ?? '', 10);
	return groups.map((group) => groupRef(group, Number.isNaN(days) ? null : days)).sort(byName);
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export async function listGrantNames(): Promise<GrantName[]> {
	const reserved = reservedGrants();
	const keycloak = await asServiceAccount();
	const roles = await keycloak.get<Role[]>(['clients', await dashboardClient(keycloak), 'roles']);
	return roles.sort(byName).flatMap(({ name }) => parseGrantName(name, reserved) ?? []);
}

export interface GrantList {
	grants: Grant[];
	unusable: string[];
}

export async function listGrants(session: Session): Promise<GrantList> {
	const reserved = reservedGrants();
	const { keycloak, roles: path } = await grantRoles(session);
	const roles = (await keycloak.get<Role[]>(path))
		.filter(({ name }) => !reserved.includes(name))
		.sort(byName);
	const names = roles.flatMap(({ name }) => parseGrantName(name, reserved) ?? []);
	const holders = await mapLimited(names, 8, (name) =>
		groupsWith(keycloak, [...path, name, 'groups'])
	);
	const counts = await subgroupCounts(keycloak, holders.flat());
	return {
		grants: names.map((name, i) => ({
			name,
			groups: groupRefs(
				holders[i].map((group) => ({ ...group, subGroupCount: counts.get(group.id) }))
			)
		})),
		unusable: roles.map(({ name }) => name).filter((name) => !parseGrantName(name, reserved))
	};
}

async function groupsWith(keycloak: KeycloakAdmin, path: string[]): Promise<KeycloakGroup[]> {
	const groups: KeycloakGroup[] = [];
	for (;;) {
		const page = await keycloak.get<KeycloakGroup[]>(path, {
			first: groups.length,
			max: ROLE_GROUPS_PAGE,
			briefRepresentation: false
		});
		groups.push(...page);
		if (page.length < ROLE_GROUPS_PAGE) return groups;
	}
}

/** Keycloak leaves `subGroupCount` out when it lists the groups of a role. */
async function subgroupCounts(
	keycloak: KeycloakAdmin,
	groups: KeycloakGroup[]
): Promise<Map<string, number | undefined>> {
	const ids = [...new Set(groups.map(({ id }) => id))];
	const counts = await mapLimited(ids, 8, async (id) => {
		try {
			return (await keycloak.get<KeycloakGroup>(['groups', id])).subGroupCount;
		} catch (e) {
			if (e instanceof KeycloakError && e.status === 404) return undefined;
			throw e;
		}
	});
	return new Map(ids.map((id, i) => [id, counts[i]]));
}

export async function grantExists(session: Session, name: GrantName): Promise<boolean> {
	const { keycloak, roles } = await grantRoles(session);
	try {
		await keycloak.get<Role>([...roles, name]);
		return true;
	} catch (e) {
		if (e instanceof KeycloakError && e.status === 404) return false;
		throw e;
	}
}

export async function createGrant(
	session: Session,
	name: GrantName,
	groups: string[]
): Promise<GroupFailure[]> {
	const { keycloak, roles } = await grantRoles(session);
	await keycloak.post(roles, { name });
	try {
		return await setGrantGroups(session, name, { add: groups, remove: [] });
	} catch (e) {
		if (refusalOf(e).code === 'not_found') throw e;
		console.error(`Created the grant ${name}, but could not give it to a group`, e);
		return groups.map((id) => ({ id, refusal: refusalOf(e) }));
	}
}

export async function setGrantGroups(
	session: Session,
	name: GrantName,
	{ add, remove }: { add: string[]; remove: string[] }
): Promise<GroupFailure[]> {
	const { keycloak, client, roles } = await grantRoles(session);
	const { id } = await keycloak.get<Role>([...roles, name]);

	const changes = [
		...add.map((group) => ({ group, change: keycloak.post })),
		...remove.map((group) => ({ group, change: keycloak.delete }))
	];
	const failed = await mapLimited(changes, 8, async ({ group, change }) => {
		try {
			await change(['groups', group, 'role-mappings', 'clients', client], [{ id, name }]);
			return [];
		} catch (e) {
			console.error(`Failed to change the grant ${name} of the group ${group}`, e);
			return [{ id: group, refusal: refusalOf(e) }];
		}
	});
	const failures: GroupFailure[] = failed.flat();
	const isMissing = ({ refusal }: GroupFailure) => refusal.code === 'not_found';
	if (!failures.some(isMissing)) return failures;

	// Keycloak answers 404 for the role, too, when it is gone or was made again.
	const role = await keycloak.get<Role>([...roles, name]);
	if (role.id !== id) throw new KeycloakError(404, 'signed-in-user', `${name} was made again`);
	return failures.map((failure) =>
		isMissing(failure) ? { ...failure, refusal: { code: 'group_not_found' } } : failure
	);
}

export async function deleteGrant(session: Session, name: GrantName): Promise<void> {
	const { keycloak, roles } = await grantRoles(session);
	await keycloak.delete([...roles, name]);
}

async function grantRoles(session: Session) {
	const client = await dashboardClient(await asServiceAccount());
	return { keycloak: asSignedInUser(session), client, roles: ['clients', client, 'roles'] };
}

async function dashboardClient(keycloak: KeycloakAdmin): Promise<string> {
	const clientId = env.KEYCLOAK_CLIENT_ID ?? '';
	const clients = await keycloak.get<Client[]>(['clients'], { clientId });
	const client = clients.find((candidate) => candidate.clientId === clientId);
	if (!client) {
		throw new Error(`Keycloak shows the dashboard no client named ${JSON.stringify(clientId)}`);
	}
	return client.id;
}

const CHECK_GROUP = 'otterscale-group-check';
const GROUPS_PAGE = 500;
const GROUPS_FRESH_MS = 60_000;
const GROUPS_USABLE_MS = 600_000;
const GROUPS_SHOWN = 50;

let knownGroups: { groups: GroupRef[]; at: number } | null = null;
let loadingGroups: Promise<GroupRef[]> | null = null;

export interface GroupSearch {
	groups: GroupRef[];
	more: boolean;
}

/**
 * Keycloak cannot search parts of an attribute, and with thousands of groups it
 * takes seconds to list them.
 */
export async function searchGroups(text: string): Promise<GroupSearch> {
	const groups = await allGroups();
	const wanted = text.trim().toLowerCase();
	const found = groups.filter(({ name, ou }) =>
		[name, ou].some((value) => value?.toLowerCase().includes(wanted))
	);
	return { groups: found.slice(0, GROUPS_SHOWN), more: found.length > GROUPS_SHOWN };
}

async function allGroups(): Promise<GroupRef[]> {
	const age = knownGroups ? Date.now() - knownGroups.at : Infinity;
	if (knownGroups && age < GROUPS_FRESH_MS) return knownGroups.groups;

	loadingGroups ??= loadGroups().finally(() => {
		loadingGroups = null;
	});
	if (!knownGroups || age >= GROUPS_USABLE_MS) return loadingGroups;
	loadingGroups.catch((e) => console.error('Failed to read the groups again', e));
	return knownGroups.groups;
}

async function loadGroups(): Promise<GroupRef[]> {
	const keycloak = await asServiceAccount();
	const groups: KeycloakGroup[] = [];
	const read = async (path: string[]) => {
		for (let first = 0; ; first += GROUPS_PAGE) {
			const page = await keycloak.get<KeycloakGroup[]>(path, {
				first,
				max: GROUPS_PAGE,
				briefRepresentation: false
			});
			for (const group of page) {
				if (path.length === 1 && group.name === CHECK_GROUP) continue;
				groups.push(group);
				if (group.subGroupCount) await read(['groups', group.id, 'children']);
			}
			if (page.length < GROUPS_PAGE) return;
		}
	};
	await read(['groups']);

	const refs = groupRefs(groups);
	knownGroups = { groups: refs, at: Date.now() };
	return refs;
}

async function mapLimited<T, R>(
	items: T[],
	limit: number,
	task: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = [];
	for (let start = 0; start < items.length; start += limit) {
		results.push(...(await Promise.all(items.slice(start, start + limit).map(task))));
	}
	return results;
}
