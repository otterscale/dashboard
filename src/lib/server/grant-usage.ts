import type {
	RbacAuthorizationK8SIoV1ClusterRoleBinding as ClusterRoleBinding,
	RbacAuthorizationK8SIoV1RoleBinding as RoleBinding
} from '@otterscale/types';

import {
	CLUSTER_GROUP_PREFIX,
	type ClusterUse,
	type GrantName,
	type GrantUse,
	type Unchecked,
	USE_FORBIDDEN
} from '$lib/grants';
import type { Workspace } from '$lib/workspace-access';

const TIMEOUT_MS = 10_000;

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
	const check = async <T>(
		group: string,
		version: string,
		resource: string,
		usesIn: (all: T[], name: GrantName) => GrantUse[]
	): Promise<{ by: GrantUse[]; unchecked: Unchecked[] }> => {
		try {
			const { items = [] } = await call<{ items?: { object?: T }[] }>(
				svelteFetch,
				'otterscale.resource.v1.ResourceService/List',
				{ cluster, group, version, resource }
			);
			const all = items.flatMap(({ object }) => object ?? []);
			return { by: usesIn(all, name), unchecked: [] };
		} catch (e) {
			return { by: [], unchecked: [{ resource, reason: reasonOf(e) }] };
		}
	};
	const rbac = 'rbac.authorization.k8s.io';

	const answers = await Promise.all([
		check<Workspace>('tenant.otterscale.io', 'v1alpha1', 'workspaces', workspaceUses),
		check<ClusterRoleBinding>(rbac, 'v1', 'clusterrolebindings', clusterRoleUses),
		check<RoleBinding>(rbac, 'v1', 'rolebindings', roleUses)
	]);
	const by = unique(answers.flatMap((answer) => answer.by));
	const unchecked = answers.flatMap((answer) => answer.unchecked);
	if (by.length > 0) {
		return { cluster, state: 'used', by, ...(unchecked.length > 0 && { unchecked }) };
	}
	return unchecked.length > 0
		? { cluster, state: 'unknown', unchecked }
		: { cluster, state: 'unused' };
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
			kind:
				roleRef.name === 'cluster-admin' &&
				metadata?.labels?.['app.kubernetes.io/name'] === 'otterscale-agent'
					? 'cluster-admin'
					: 'cluster-binding',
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
			() => reject(new Error(`No answer to ${procedure} within ${TIMEOUT_MS / 1000} seconds`)),
			TIMEOUT_MS
		);
	});
	return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}
