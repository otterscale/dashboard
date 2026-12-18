import type { JsonValue } from '@bufbuild/protobuf';
import type { ColumnDef } from '@tanstack/table-core';
import { describe, expect, it } from 'vitest';

import {
	withWorkspaceColumn,
	withWorkspaceSchema,
	workspaceOfRow,
	workspacesByNamespace
} from './workspace-column';

type Columns = ColumnDef<Record<string, JsonValue>>[];
const ids = (columns: Columns) => columns.map((column) => column.id);

describe('withWorkspaceColumn', () => {
	it('puts Workspace right after Namespace, hidden by default', () => {
		const columns = withWorkspaceColumn(
			[{ id: 'Name' }, { id: 'Namespace' }, { id: 'Age' }] as Columns,
			{},
			{}
		);
		expect(ids(columns)).toEqual(['Name', 'Namespace', 'Workspace', 'Age']);
		expect(columns[2].meta).toEqual({ defaultHidden: true });
	});

	it('leaves a list without a Namespace column, or with its own Workspace column, alone', () => {
		const cluster = [{ id: 'Name' }, { id: 'Age' }] as Columns;
		expect(withWorkspaceColumn(cluster, {}, {})).toBe(cluster);
		const own = [{ id: 'Namespace' }, { id: 'Workspace' }] as Columns;
		expect(withWorkspaceColumn(own, {}, {})).toBe(own);
	});
});

describe('withWorkspaceSchema', () => {
	it('adds the entry only beside a Namespace entry', () => {
		expect(withWorkspaceSchema({ Name: 'text', Namespace: 'text' }, 'text')).toEqual({
			Name: 'text',
			Namespace: 'text',
			Workspace: 'text'
		});
		const cluster = { Name: 'text' };
		expect(withWorkspaceSchema(cluster, 'text')).toBe(cluster);
	});
});

describe('workspaceOfRow', () => {
	const workspaces = workspacesByNamespace([
		{ metadata: { name: 'team-a' }, spec: { namespace: 'ns-1' } },
		{ metadata: { name: 'broken' }, spec: {} },
		null
	]);

	it('names the workspace that owns the namespace', () => {
		expect(workspaceOfRow({ Namespace: 'ns-1' }, workspaces)).toBe('team-a');
	});

	it('is null for a system namespace and for a row without one', () => {
		expect(workspaceOfRow({ Namespace: 'kube-system' }, workspaces)).toBeNull();
		expect(workspaceOfRow({ Namespace: null }, workspaces)).toBeNull();
	});
});
