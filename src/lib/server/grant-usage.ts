import type {
	RbacAuthorizationK8SIoV1ClusterRoleBinding as ClusterRoleBinding,
	RbacAuthorizationK8SIoV1RoleBinding as RoleBinding
} from '@otterscale/types';

import {
	CLUSTER_GROUP_PREFIX,
	type ClusterUse,
	type GrantName,
	type GrantUse,
	USE_FORBIDDEN
} from '$lib/grants';
import type { Workspace } from '$lib/workspace-access';

const TIMEOUT_MS = 10_000;

/**
 * Where a grant is still named, one answer for every connected cluster. It asks
 * as the signed-in user, so a cluster they may not look into is `unknown`, and
 * so is one that does not answer.
 */
export async function findGrantUse(
	svelteFetch: typeof fetch,
	name: GrantName
): Promise<ClusterUse[]> {
	const { links = [] } = await call<{ links?: { cluster: string }[] }>(
		svelteFetch,
		'otterscale.link.v1.LinkService/ListLinks',
		{}
	);
	const clusters = links.map(({ cluster }) => cluster).sort();
	return Promise.all(clusters.map((cluster) => useIn(svelteFetch, cluster, name)));
}

async function useIn(
	svelteFetch: typeof fetch,
	cluster: string,
	name: GrantName
): Promise<ClusterUse> {
	const list = async <T>(group: string, version: string, resource: string): Promise<T[]> => {
		const { items = [] } = await call<{ items?: { object?: T }[] }>(
			svelteFetch,
			'otterscale.resource.v1.ResourceService/List',
			{ cluster, group, version, resource }
		);
		return items.flatMap(({ object }) => object ?? []);
	};
	const rbac = 'rbac.authorization.k8s.io';

	const answers = await Promise.allSettled([
		list<Workspace>('tenant.otterscale.io', 'v1alpha1', 'workspaces').then((all) =>
			workspaceUses(all, name)
		),
		list<ClusterRoleBinding>(rbac, 'v1', 'clusterrolebindings').then((all) =>
			clusterRoleUses(all, name)
		),
		list<RoleBinding>(rbac, 'v1', 'rolebindings').then((all) => roleUses(all, name))
	]);

	// One place that names it settles the matter, whatever else could not be read.
	const by = answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
	if (by.length > 0) return { cluster, state: 'used', by: unique(by) };

	const failure = answers.find((answer) => answer.status === 'rejected');
	if (failure) return { cluster, state: 'unknown', reason: reasonOf(failure.reason) };
	return { cluster, state: 'unused' };
}

function workspaceUses(workspaces: Workspace[], name: GrantName): GrantUse[] {
	return workspaces
		.filter(({ spec }) => spec?.groups?.some(({ subject }) => subject === name))
		.map(({ metadata }) => ({ kind: 'workspace', name: metadata?.name ?? '' }));
}

function clusterRoleUses(bindings: ClusterRoleBinding[], name: GrantName): GrantUse[] {
	return bindings
		.filter((binding) => names(binding, name))
		.map(({ metadata, roleRef }) => ({
			// The agent's own binding holds the administrators set when the cluster was connected.
			kind:
				roleRef.name === 'cluster-admin' &&
				metadata?.labels?.['app.kubernetes.io/name'] === 'otterscale-agent'
					? 'cluster-admin'
					: 'binding',
			name: metadata?.name ?? ''
		}));
}

function roleUses(bindings: RoleBinding[], name: GrantName): GrantUse[] {
	return bindings
		.filter((binding) => names(binding, name))
		.map(({ metadata }) => {
			const owner = metadata?.ownerReferences?.find(({ kind }) => kind === 'Workspace');
			return owner
				? { kind: 'workspace', name: owner.name }
				: { kind: 'binding', name: `${metadata?.namespace}/${metadata?.name}` };
		});
}

function names({ subjects }: ClusterRoleBinding | RoleBinding, name: GrantName): boolean {
	return !!subjects?.some(
		(subject) => subject.kind === 'Group' && subject.name === CLUSTER_GROUP_PREFIX + name
	);
}

/** A workspace is found by its spec and again by the bindings made from it. */
function unique(uses: GrantUse[]): GrantUse[] {
	return [...new Map(uses.map((use) => [`${use.kind}:${use.name}`, use])).values()];
}

class ApiError extends Error {
	constructor(
		readonly code: string | undefined,
		message: string
	) {
		super(message);
	}
}

function reasonOf(failure: unknown): string {
	if (failure instanceof ApiError && failure.code === 'permission_denied') return USE_FORBIDDEN;
	return failure instanceof Error ? failure.message : String(failure);
}

async function call<T>(svelteFetch: typeof fetch, procedure: string, request: object): Promise<T> {
	const answer = (async () => {
		const response = await svelteFetch(`/${procedure}`, {
			method: 'POST',
			headers: { 'x-proxy-target': 'api', 'Content-Type': 'application/json' },
			body: JSON.stringify(request)
		});
		if (!response.ok) {
			const { code, message } = (await response.json().catch(() => ({}))) as {
				code?: string;
				message?: string;
			};
			throw new ApiError(code, message ?? `${response.status} ${response.statusText}`.trim());
		}
		return (await response.json()) as T;
	})();

	let timer: ReturnType<typeof setTimeout>;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new Error(`No answer within ${TIMEOUT_MS / 1000} seconds`)),
			TIMEOUT_MS
		);
	});
	return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}
