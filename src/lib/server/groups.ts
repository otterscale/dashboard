import type { GroupRef, GroupSearch } from '$lib/groups';

import { groupRef, type KeycloakGroup } from './directory-group';
import { asServiceAccount, KeycloakError } from './keycloak-admin';

// Made for a short time by the cleanup CronJob of the otterscale chart. Must match the chart's name.
const CHECK_GROUP = 'otterscale-group-check';
const GROUPS_PAGE = 500;
const GROUPS_FRESH_MS = 60_000;
const GROUPS_USABLE_MS = 600_000;
const GROUPS_SHOWN = 50;

let knownGroups: { groups: GroupRef[]; at: number } | null = null;
let loadingGroups: Promise<GroupRef[]> | null = null;

export async function getGroup(id: string): Promise<GroupRef | null> {
	const keycloak = await asServiceAccount();
	try {
		return groupRef(await keycloak.get<KeycloakGroup>(['groups', id]));
	} catch (e) {
		if (e instanceof KeycloakError && e.status === 404) return null;
		throw e;
	}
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
	const found = new Map<string, GroupRef>();
	const read = async (path: string[]) => {
		for (let first = 0; ; first += GROUPS_PAGE) {
			const page = await keycloak.get<KeycloakGroup[]>(path, {
				first,
				max: GROUPS_PAGE,
				briefRepresentation: false
			});
			for (const group of page) {
				if (path.length === 1 && group.name === CHECK_GROUP) continue;
				found.set(group.id, groupRef(group));
				if (group.subGroupCount) await read(['groups', group.id, 'children']);
			}
			if (page.length < GROUPS_PAGE) return;
		}
	};
	await read(['groups']);

	const groups = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
	knownGroups = { groups, at: Date.now() };
	return groups;
}
