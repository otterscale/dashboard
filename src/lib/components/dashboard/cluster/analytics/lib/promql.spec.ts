import { describe, expect, it } from 'vitest';

import {
	averaged,
	hamiWorkload,
	inNamespace,
	nodeKpiQueries,
	nodePodQueries,
	q,
	restartBucketsQuery,
	restartedPodQueries,
	restartsByNode
} from './promql';

describe('hamiWorkload', () => {
	it('copies exported_namespace and exported_pod over the exporter’s own labels when set', () => {
		const expr = hamiWorkload('hami_vgpu_memory_allocated_bytes');
		expect(expr).toContain('"namespace", "$1", "exported_namespace", "(.+)"');
		expect(expr).toContain('"pod", "$1", "exported_pod", "(.+)"');
	});
});

describe('inNamespace', () => {
	it('filters a relabelled expression with a join, since a selector cannot follow label_replace', () => {
		expect(inNamespace('x', 'team-ai')).toBe(
			'(x) and on (namespace) label_replace(vector(1), "namespace", "team-ai", "", "")'
		);
	});
});

describe('averaged', () => {
	it('averages every number over the window except restarts, which are already a window total', () => {
		const out = averaged({ cpuUse: 'a', restarts: 'b' }, '3600s', 60);
		expect(out.cpuUse).toBe('avg_over_time((a)[3600s:60s])');
		expect(out.restarts).toBe('b');
	});
});

describe('nodePodQueries', () => {
	it('escapes the node name', () => {
		expect(q('a"b')).toBe('"a\\"b"');
		expect(nodePodQueries('gpu-01').pods).toContain('node="gpu-01"');
	});

	it('keys GPU capacity and use by device_uuid so DCGM lines up with HAMi', () => {
		const queries = nodePodQueries('gpu-01');
		expect(queries.gpuTotal).toContain('"device_uuid", "$1", "UUID"');
		expect(queries.gpuTotal).toContain('DCGM_FI_DEV_FB_RESERVED{hostname="gpu-01"}');
		expect(queries.gpuUsed).toContain('DCGM_FI_DEV_FB_USED{hostname="gpu-01"}');
	});

	it('folds repeated scrapes and adds up MIG instances, one series per card', () => {
		const perCard =
			'sum by (hostname, UUID, modelName, device, gpu) (max by (hostname, UUID, modelName, device, gpu, GPU_I_ID) (';
		expect(nodePodQueries('gpu-01').gpuTotal).toContain(perCard);
		expect(nodePodQueries('gpu-01').gpuUsed).toContain(perCard);
		const kpis = nodeKpiQueries('gpu-01', undefined);
		expect(kpis.gpuCap).toContain(perCard);
		expect(kpis.gpuCards).toBe('count(count by (UUID) (DCGM_FI_DEV_FB_USED{hostname="gpu-01"}))');
	});
});

describe('restart joins', () => {
	it('places a pod deleted before the end where it last ran', () => {
		const expr = restartsByNode('6h');
		expect(expr).toContain('max by (namespace, pod, node) (kube_pod_info)');
		expect(expr).toContain(
			'or on (namespace, pod) topk by (namespace, pod) (1, max by (namespace, pod, node) (last_over_time(kube_pod_info[6h])))'
		);
	});

	it('scopes a node to the pods seen on it during each bucket', () => {
		expect(restartBucketsQuery({ node: 'n1' }, 300)).toContain(
			'last_over_time(kube_pod_info{node="n1"}[300s])'
		);
	});

	it('keeps the last reason of a pod that is gone', () => {
		const { reason } = restartedPodQueries({ namespace: 'ns' }, '6h');
		expect(reason).toContain(
			'last_over_time(kube_pod_container_status_last_terminated_reason{namespace="ns"}[6h])'
		);
	});
});
