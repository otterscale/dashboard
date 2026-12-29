/** A group in Keycloak, under the name and place that the directory gives it. */
export interface GroupRef {
	id: string;
	name: string;
	ou?: string;
	missing?: true;
}

export interface GroupSearch {
	groups: GroupRef[];
	more: boolean;
}

const GROUP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isGroupId(value: unknown): value is string {
	return typeof value === 'string' && GROUP_ID.test(value);
}
