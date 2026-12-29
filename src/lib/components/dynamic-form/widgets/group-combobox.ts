import type { GroupRef, GroupSearch } from '$lib/groups';
import { m } from '$lib/messages';

export async function searchGroups(text: string, signal: AbortSignal): Promise<GroupSearch> {
	const response = await fetch(`/rest/groups?search=${encodeURIComponent(text)}`, { signal });
	if (!response.ok) throw new Error(await reasonOf(response));
	return response.json();
}

/** Null when Keycloak has no such group. */
export async function findGroup(id: string): Promise<GroupRef | null> {
	const response = await fetch(`/rest/groups/${encodeURIComponent(id)}`);
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(await reasonOf(response));
	return response.json();
}

async function reasonOf(response: Response): Promise<string> {
	if (response.status === 401) return m.groups_signed_out();
	const answer = await response.json().catch(() => null);
	return answer?.message ?? `${response.status} ${response.statusText}`.trim();
}

/** Undefined for a group that is as it should be, or that could not be looked up. */
export function groupProblem(group: GroupRef | null | undefined): string | undefined {
	if (group === null) return m.group_gone();
	return group?.missing && m.group_mismatch();
}
