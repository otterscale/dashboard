import type { GroupRef, GroupSearch } from '$lib/groups';

export async function searchGroups(text: string, signal: AbortSignal): Promise<GroupSearch> {
	const response = await fetch(`/rest/groups?search=${encodeURIComponent(text)}`, { signal });
	if (!response.ok) throw new Error(await reasonOf(response));
	return response.json();
}

/** `null` when the group is gone, `undefined` when that could not be found out. */
export async function findGroup(id: string): Promise<GroupRef | null | undefined> {
	try {
		const response = await fetch(`/rest/groups/${encodeURIComponent(id)}`);
		if (response.status === 404) return null;
		if (!response.ok) throw new Error(await reasonOf(response));
		return await response.json();
	} catch (error) {
		console.error(
			`Failed to look up the group ${id}, so the name in the workspace is left as it is:`,
			error
		);
		return undefined;
	}
}

async function reasonOf(response: Response): Promise<string> {
	if (response.status === 401) return 'You are signed out. Sign in again.';
	const answer = await response.json().catch(() => null);
	return answer?.message ?? `${response.status} ${response.statusText}`.trim();
}

/** `taken` has the groups of every row, so also the `value` of the row itself. */
export function offered(
	groups: GroupRef[],
	value: unknown,
	taken: (string | undefined)[]
): GroupRef[] {
	return groups.filter(({ id }) => id === value || !taken.includes(id));
}

/** With `more`, the groups that match but are not shown can still be free. */
export function noneFound(choices: GroupRef[], more: boolean): boolean {
	return choices.length === 0 && !more;
}

/** A lookup that failed says nothing about the group, so what is known stays. */
export function remember(
	known: Map<string, GroupRef | null>,
	id: string,
	group: GroupRef | null | undefined
): void {
	if (group !== undefined) known.set(id, group);
}

export function groupProblem(group: GroupRef | null | undefined): string | undefined {
	if (group === null) return 'This group no longer exists.';
	return group?.missing && 'Does not match the directory. Members may have no access.';
}
