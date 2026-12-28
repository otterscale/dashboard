import lodash from 'lodash';

import {
	type GrantNameProblem,
	type GrantRefusal,
	type GroupFailure,
	type GroupRef,
	type Unchecked,
	USE_FORBIDDEN
} from '$lib/grants';
import { m } from '$lib/messages';

export type Answer<T> = { ok: true; data: T } | { ok: false; refusal: GrantRefusal };

export async function ask<T>(
	path: string,
	{ method = 'GET', body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {}
): Promise<Answer<T>> {
	try {
		const response = await fetch(path, {
			method,
			signal,
			headers: { 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		if (response.status === 204) return { ok: true, data: undefined as T };
		const answer = await response.json().catch((e) => {
			if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim());
			if (method === 'GET') throw e;
			return null;
		});
		if (answer === null) return { ok: false, refusal: { code: 'answer_lost' } };
		return response.ok ? { ok: true, data: answer } : { ok: false, refusal: answer };
	} catch (e) {
		return {
			ok: false,
			refusal: { code: 'failed', message: e instanceof Error ? e.message : String(e) }
		};
	}
}

export const grantPath = (name: string) => `/rest/grants/${encodeURIComponent(name)}`;

const NAME_PROBLEMS: Record<GrantNameProblem, () => string> = {
	empty: m.grants_name_empty,
	too_long: m.grants_name_too_long,
	blank_ends: m.grants_name_blank_ends,
	prefix: m.grants_name_prefix,
	characters: m.grants_name_characters,
	dots: m.grants_name_dots,
	reserved: m.grants_name_reserved
};

export const explainName = (problem: GrantNameProblem) => NAME_PROBLEMS[problem]();

export function explain(refusal: GrantRefusal): string {
	switch (refusal.code) {
		case 'signed_out':
			return m.grants_signed_out();
		case 'not_platform_admin':
			return m.grants_not_platform_admin();
		case 'revoked':
			return m.grants_revoked();
		case 'not_found':
			return m.grants_not_found();
		case 'group_not_found':
			return m.grants_group_not_found();
		case 'duplicate':
			return m.grants_name_duplicate();
		case 'name':
			return explainName(refusal.problem);
		case 'in_use':
			return m.grants_in_use();
		case 'confirm':
			return m.grants_confirm_again();
		case 'answer_lost':
			return m.grants_answer_lost();
		default:
			return m.grants_failed({ message: refusal.message ?? refusal.code });
	}
}

/** A line for every reason, with the groups it kept from changing. */
export function explainGroups(failed: GroupFailure[], groups: GroupRef[]): string {
	const nameOf = (id: string) => {
		const { name, ou } = groups.find((group) => group.id === id) ?? { name: id };
		return ou ? m.grants_group_in_ou({ name, ou }) : name;
	};
	const byReason = lodash.groupBy(failed, ({ refusal }) => explain(refusal));
	return Object.entries(byReason)
		.map(([reason, all]) =>
			m.grants_groups_failed({ groups: all.map(({ id }) => nameOf(id)).join(', '), reason })
		)
		.join('\n');
}

/** A line for every reason, with the resources it kept from being listed. */
export function explainUnchecked(unchecked: Unchecked[]): string[] {
	const byReason = lodash.groupBy(unchecked, ({ reason }) => reason);
	return Object.entries(byReason).map(([reason, all]) =>
		m.grants_use_unknown({
			resources: all.map(({ resource }) => resource).join(', '),
			reason: reason === USE_FORBIDDEN ? m.grants_use_forbidden() : reason
		})
	);
}
