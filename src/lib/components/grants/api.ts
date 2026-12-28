import type { GrantNameProblem, GrantRefusal } from '$lib/grants';
import { m } from '$lib/messages';

export type Answer<T> = { ok: true; data: T } | { ok: false; refusal: GrantRefusal };

/** Sends a request about grants or groups, and never throws: what fails is a refusal, too. */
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
		const answer = await response.json();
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
		case 'duplicate':
			return m.grants_name_duplicate();
		case 'name':
			return explainName(refusal.problem);
		case 'in_use':
			return m.grants_in_use();
		case 'confirm':
			return m.grants_confirm_again();
		default:
			return m.grants_failed({ message: refusal.message ?? refusal.code });
	}
}
