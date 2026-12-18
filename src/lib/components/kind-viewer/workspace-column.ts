import type { JsonValue } from '@bufbuild/protobuf';
import type { Column, ColumnDef, Row } from '@tanstack/table-core';

import { DynamicTableCell, DynamicTableHeader } from '$lib/components/dynamic-table';
import type { DataSchemaType, UISchemaType } from '$lib/components/dynamic-table/utils';
import { renderComponent } from '$lib/components/ui/data-table';

// Every list that has a Namespace column gets a Workspace column beside it: the name of the
// workspace that owns the row's namespace, which is what people know the namespace by. It is
// added here, once, rather than in each kind's column file.

type Datum = Record<string, JsonValue>;

export const NAMESPACE_COLUMN = 'Namespace';
export const WORKSPACE_COLUMN = 'Workspace';

/** `schemas` with the Workspace column's entry, when the kind has a Namespace column. */
export function withWorkspaceSchema<T>(schemas: Record<string, T>, schema: T): Record<string, T> {
	if (!(NAMESPACE_COLUMN in schemas) || WORKSPACE_COLUMN in schemas) return schemas;
	return { ...schemas, [WORKSPACE_COLUMN]: schema };
}

/** `columns` with a Workspace column after Namespace; unchanged when there is no Namespace. */
export function withWorkspaceColumn(
	columns: ColumnDef<Datum>[],
	uiSchemas: Record<string, UISchemaType>,
	dataSchemas: Record<string, DataSchemaType>
): ColumnDef<Datum>[] {
	const at = columns.findIndex((column) => column.id === NAMESPACE_COLUMN);
	if (at < 0 || columns.some((column) => column.id === WORKSPACE_COLUMN)) return columns;
	const workspace: ColumnDef<Datum> = {
		id: WORKSPACE_COLUMN,
		header: ({ column }: { column: Column<Datum> }) =>
			renderComponent(DynamicTableHeader, { column, dataSchemas }),
		cell: ({ column, row }: { column: Column<Datum>; row: Row<Datum> }) =>
			renderComponent(DynamicTableCell, { row, column, uiSchemas }),
		accessorKey: WORKSPACE_COLUMN,
		// Hidden until asked for, like Namespace.
		meta: { defaultHidden: true }
	};
	return [...columns.slice(0, at + 1), workspace, ...columns.slice(at + 1)];
}

/** Workspace name by the namespace it owns, from listed Workspace objects. */
export function workspacesByNamespace(objects: unknown[]): Map<string, string> {
	const out = new Map<string, string>();
	for (const object of objects) {
		const o = object as { metadata?: { name?: unknown }; spec?: { namespace?: unknown } };
		const name = o?.metadata?.name;
		const namespace = o?.spec?.namespace;
		if (typeof name === 'string' && name && typeof namespace === 'string' && namespace) {
			out.set(namespace, name);
		}
	}
	return out;
}

/** The row's Workspace value: null for a namespace no workspace owns. */
export function workspaceOfRow(datum: Datum, workspaces: Map<string, string>): string | null {
	const namespace = datum[NAMESPACE_COLUMN];
	return (typeof namespace === 'string' && workspaces.get(namespace)) || null;
}
