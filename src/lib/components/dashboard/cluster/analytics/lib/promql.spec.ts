import { describe, expect, it } from 'vitest';

import {
	averaged,
	hamiWorkload,
	inNamespace,
	migPodMetric,
	NODE_FACTS,
	nodeGpuHistoryQueries,
	nodeGpuWindowQueries,
	nodeHistoryQueries,
	nodeKpiQueries,
	nodePodQueries,
	nodeRankingQueries,
	POD_GPU_UTILIZATION,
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

describe('a card in MIG mode', () => {
	// DCGM reports such a card only as its GPU instances: no utilization, and no whole-card total.
	const instances = 'DCGM_FI_DEV_FB_USED{GPU_I_ID!="",hostname="gpu-01"}';

	it('takes its capacity from HAMi, since its instances add up to less than the card', () => {
		for (const expr of [
			nodeKpiQueries('gpu-01', undefined).gpuCap,
			nodePodQueries('gpu-01').gpuTotal,
			nodeGpuWindowQueries('gpu-01', '3600s').total
		]) {
			expect(expr).toContain('hami_gpu_memory_limit_bytes');
			expect(expr).toContain(`and on (UUID) count by (UUID) (${instances})`);
		}
		expect(nodeRankingQueries().gpuAlloc).toContain('hami_gpu_memory_limit_bytes');
	});

	it('reads utilization from its instances wherever a card’s utilization is shown', () => {
		const active = 'DCGM_FI_PROF_GR_ENGINE_ACTIVE{GPU_I_ID!=""';
		expect(nodeRankingQueries().gpuUtil).toContain(active);
		expect(nodeHistoryQueries('gpu-01', undefined).gpuUtil).toContain(
			`${active},hostname="gpu-01"}`
		);
		expect(nodeGpuHistoryQueries('gpu-01').util).toContain(`${active},hostname="gpu-01"}`);
		expect(nodeGpuWindowQueries('gpu-01', '3600s').utilAvg).toContain('[3600s:1m]');
	});

	it('keeps DCGM_FI_DEV_GPU_UTIL for a whole card', () => {
		expect(nodeGpuHistoryQueries('gpu-01').util).toContain(
			'DCGM_FI_DEV_GPU_UTIL{GPU_I_ID="",hostname="gpu-01"}'
		);
	});

	it('adds up its instances’ use instead of keeping the largest', () => {
		expect(nodeGpuHistoryQueries('gpu-01').used).toContain(
			'sum by (hostname, UUID, modelName, device, gpu) (max by (hostname, UUID, modelName, device, gpu, GPU_I_ID) ('
		);
	});

	it('still counts as a GPU on its node', () => {
		expect(NODE_FACTS.gpus).toContain('count by (hostname, UUID) (DCGM_FI_DEV_FB_USED)');
		expect(NODE_FACTS.gpus).not.toContain('DCGM_FI_DEV_GPU_UTIL');
	});
});

describe('a MIG pod', () => {
	it('is matched to its GPU instance through hami_mig_device_info', () => {
		const expr = migPodMetric('x');
		expect(expr).toContain('hami_mig_device_info');
		expect(expr).toContain('"UUID", "$1", "device_uuid", "(.+)"');
		expect(expr).toContain('"GPU_I_ID", "$1", "gpu_instance_id", "(.+)"');
		expect(expr.endsWith('* on (UUID, GPU_I_ID) group_left () x')).toBe(true);
	});

	it('reads its use and utilization from DCGM, and leaves HAMi-core’s zeros out', () => {
		const { gpuTracked, gpuSlices } = nodePodQueries('gpu-01');
		expect(gpuTracked).toContain('hami_vgpu_memory_used_bytes{device_uuid!~"MIG-.*"}');
		expect(gpuTracked).toContain('DCGM_FI_DEV_FB_USED{GPU_I_ID!="",hostname="gpu-01"}');
		expect(gpuSlices).toContain('sum by (namespace, pod, device_uuid, profile, gpu_instance_id)');
		expect(POD_GPU_UTILIZATION).toContain(
			'hami_container_device_utilization_ratio{device_uuid!~"MIG-.*"}'
		);
		expect(POD_GPU_UTILIZATION).toContain('DCGM_FI_PROF_GR_ENGINE_ACTIVE{GPU_I_ID!=""}');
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
