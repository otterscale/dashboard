import * as env from '$app/env/private';
import {
	type Grant,
	type GrantName,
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
import type { Session } from './session';

interface Client {
	id: string;
	clientId: string;
}

interface Role {
	id: string;
	name: string;
}

/** The most Keycloak gives for one request to list the groups of a role. */
const PAGE = 100;

/** The grants that are neither listed nor changed here: they make people admins. */
export function reservedGrants(): string[] {
	if (!env.HARBOR_ADMIN_GRANT) {
		throw new Error('HARBOR_ADMIN_GRANT is not configured');
	}
	return [PLATFORM_ADMIN_GRANT, env.HARBOR_ADMIN_GRANT];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Every grant that a workspace or a cluster can be given, by name. */
export async function listGrantNames(): Promise<GrantName[]> {
	const reserved = reservedGrants();
	const keycloak = await asServiceAccount();
	const roles = await keycloak.get<Role[]>(['clients', await dashboardClient(keycloak), 'roles']);
	return roles.sort(byName).flatMap(({ name }) => parseGrantName(name, reserved) ?? []);
}

export interface GrantList {
	grants: Grant[];
	/** Client roles made in Keycloak itself whose names cannot be used as a grant. */
	unusable: string[];
}

/** Every grant with the groups that have it, as the signed-in platform admin. */
export async function listGrants(session: Session): Promise<GrantList> {
	const reserved = reservedGrants();
	const { keycloak, roles: path } = await grantRoles(session);
	const roles = (await keycloak.get<Role[]>(path))
		.filter(({ name }) => !reserved.includes(name))
		.sort(byName);
	const names = roles.flatMap(({ name }) => parseGrantName(name, reserved) ?? []);
	return {
		grants: await mapLimited(names, 8, async (name) => ({
			name,
			groups: (await groupsWith(keycloak, [...path, name, 'groups'])).map(groupRef).sort(byName)
		})),
		unusable: roles.map(({ name }) => name).filter((name) => !parseGrantName(name, reserved))
	};
}

async function groupsWith(keycloak: KeycloakAdmin, path: string[]): Promise<KeycloakGroup[]> {
	const groups: KeycloakGroup[] = [];
	for (;;) {
		const page = await keycloak.get<KeycloakGroup[]>(path, {
			first: groups.length,
			max: PAGE,
			briefRepresentation: false
		});
		groups.push(...page);
		if (page.length < PAGE) return groups;
	}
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

/**
 * Creates a grant and gives it to `groups`, by ID. Returns the groups that did
 * not get it: the grant stays without them, and giving it can be tried again.
 */
export async function createGrant(
	session: Session,
	name: GrantName,
	groups: string[]
): Promise<string[]> {
	const { keycloak, roles } = await grantRoles(session);
	await keycloak.post(roles, { name });
	try {
		return await setGrantGroups(session, name, { add: groups, remove: [] });
	} catch (e) {
		console.error(`Created the grant ${name}, but could not give it to a group`, e);
		return groups;
	}
}

/**
 * Gives a grant to groups and takes it from others, by ID. Only the difference
 * is asked for, so that two admins do not undo each other's changes. Returns
 * the groups where that failed.
 */
export async function setGrantGroups(
	session: Session,
	name: GrantName,
	{ add, remove }: { add: string[]; remove: string[] }
): Promise<string[]> {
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
			// Whoever may not change one group may not change any.
			if (e instanceof KeycloakError && e.status === 403) throw e;
			console.error(`Failed to change the grant ${name} of the group ${group}`, e);
			return [group];
		}
	});
	return failed.flat();
}

export async function deleteGrant(session: Session, name: GrantName): Promise<void> {
	const { keycloak, roles } = await grantRoles(session);
	await keycloak.delete([...roles, name]);
}

/** The client roles as the signed-in user, who cannot look the client up. */
async function grantRoles(session: Session) {
	const client = await dashboardClient(await asServiceAccount());
	return { keycloak: asSignedInUser(session), client, roles: ['clients', client, 'roles'] };
}

/** Keycloak's own ID of the dashboard's client, which only the dashboard itself may look up. */
async function dashboardClient(keycloak: KeycloakAdmin): Promise<string> {
	const clientId = env.KEYCLOAK_CLIENT_ID ?? '';
	const clients = await keycloak.get<Client[]>(['clients'], { clientId });
	const client = clients.find((candidate) => candidate.clientId === clientId);
	if (!client) {
		throw new Error(`Keycloak shows the dashboard no client named ${JSON.stringify(clientId)}`);
	}
	return client.id;
}

/** A top-level group that Keycloak's setup keeps for its own check. */
const CHECK_GROUP = 'otterscale-group-check';
const GROUPS_PAGE = 500;
const GROUPS_FRESH_MS = 60_000;
const GROUPS_SHOWN = 50;

let knownGroups: { groups: GroupRef[]; at: number } | null = null;
let loadingGroups: Promise<GroupRef[]> | null = null;

export interface GroupSearch {
	groups: GroupRef[];
	/** Whether more groups match than are given. */
	more: boolean;
}

/**
 * The groups whose name or OU contains `text`. Keycloak cannot search parts of
 * an attribute, and with thousands of groups it takes seconds to list them, so
 * the list is kept, and read again behind the answer once it is a minute old.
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
	if (knownGroups && Date.now() - knownGroups.at < GROUPS_FRESH_MS) return knownGroups.groups;

	loadingGroups ??= loadGroups().finally(() => {
		loadingGroups = null;
	});
	if (!knownGroups) return loadingGroups;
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

	const refs = groups.map(groupRef).sort(byName);
	knownGroups = { groups: refs, at: Date.now() };
	return refs;
}

/** Runs `task` for every item, at most `limit` at a time, and keeps the order. */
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
