import { describe, expect, it } from 'vitest';

import {
	copiedMetadata,
	deploymentSelector,
	isTemplateKey,
	modelEntrySelector,
	TEMPLATE_ANNOTATIONS,
	templateRole,
	withoutTemplateKeys
} from './contract';

const template = {
	metadata: {
		name: 'qwen-qwen3-8-27b-fp8-pro6000-a-4o1g-1r-a',
		namespace: 'otterscale-system',
		labels: {
			'template.phison.com/template-role': 'deployment',
			'template.phison.com/model': 'qwen3-8-27b-fp8',
			'template.phison.com/workload': 'agent',
			'app.kubernetes.io/part-of': 'catalog'
		},
		annotations: {
			'template.phison.com/max-model-len': '65536',
			'maas.phison.com/api-schema': 'OpenAI'
		}
	}
};

describe('selectors', () => {
	it('select model entries and the deployment templates of one model', () => {
		expect(modelEntrySelector).toBe('template.phison.com/template-role=model');
		expect(deploymentSelector('qwen3-8-27b-fp8')).toBe(
			'template.phison.com/template-role=deployment,template.phison.com/model=qwen3-8-27b-fp8'
		);
	});
});

describe('isTemplateKey', () => {
	it('matches the current and earlier prefixes only', () => {
		expect(isTemplateKey('template.phison.com/workload')).toBe(true);
		expect(isTemplateKey('template.otterscale.io/template-role')).toBe(true);
		expect(isTemplateKey('maas.phison.com/api-schema')).toBe(false);
		expect(isTemplateKey('template.phison.com')).toBe(false);
	});
});

describe('templateRole', () => {
	it('reads the role under the current prefix', () => {
		expect(templateRole(template)).toBe('deployment');
	});

	it('reads the role an earlier contract wrote', () => {
		expect(
			templateRole({ metadata: { labels: { 'template.otterscale.io/template-role': 'model' } } })
		).toBe('model');
	});

	it('is undefined for an object outside the catalog', () => {
		expect(templateRole({ metadata: { labels: { app: 'x' } } })).toBeUndefined();
		expect(templateRole(undefined)).toBeUndefined();
	});
});

describe('withoutTemplateKeys', () => {
	it('keeps the keys of other owners', () => {
		expect(withoutTemplateKeys(template.metadata.labels)).toEqual({
			'app.kubernetes.io/part-of': 'catalog'
		});
		expect(withoutTemplateKeys(undefined)).toEqual({});
	});
});

describe('copiedMetadata', () => {
	it('drops the catalog keys and records the source template', () => {
		expect(copiedMetadata(template)).toEqual({
			labels: { 'app.kubernetes.io/part-of': 'catalog' },
			annotations: {
				'maas.phison.com/api-schema': 'OpenAI',
				[TEMPLATE_ANNOTATIONS.templateName]: 'qwen-qwen3-8-27b-fp8-pro6000-a-4o1g-1r-a'
			}
		});
	});

	it('removes the template keys an earlier deploy left, of any contract', () => {
		const current = {
			metadata: {
				labels: {
					'template.otterscale.io/template-role': 'deployment',
					'template.phison.com/workload': 'retrieval',
					team: 'search'
				},
				annotations: {
					'template.phison.com/template-name': 'an-older-template',
					'template.otterscale.io/description': 'stale',
					note: 'kept'
				}
			}
		};
		expect(copiedMetadata(template, current)).toEqual({
			labels: { team: 'search', 'app.kubernetes.io/part-of': 'catalog' },
			annotations: {
				note: 'kept',
				'maas.phison.com/api-schema': 'OpenAI',
				[TEMPLATE_ANNOTATIONS.templateName]: 'qwen-qwen3-8-27b-fp8-pro6000-a-4o1g-1r-a'
			}
		});
	});
});
