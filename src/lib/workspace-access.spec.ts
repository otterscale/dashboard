import { describe, expect, it } from 'vitest';

import { type Workspace, workspaceRole, workspacesOf } from './workspace-access';

function workspace(name: string, members: { subject: string; role: string }[]): Workspace {
	return { metadata: { name }, spec: { namespace: name, members } } as Workspace;
}

const amy = { sub: 'amy' };
const owner = { subject: 'owner', role: 'admin' };

describe('workspaceRole', () => {
	it('is null for someone who is no member', () => {
		expect(workspaceRole(workspace('w', [owner]), amy)).toBeNull();
	});

	it('is the one the member has', () => {
		const w = workspace('w', [owner, { subject: 'amy', role: 'view' }]);
		expect(workspaceRole(w, amy)).toBe('view');
	});
});

describe('workspacesOf', () => {
	it('keeps those of the user, in order', () => {
		const all = [
			workspace('first', [owner, { subject: 'amy', role: 'view' }]),
			workspace('other', [owner]),
			workspace('own', [{ subject: 'amy', role: 'admin' }])
		];
		expect(workspacesOf(all, amy).map((w) => w.metadata?.name)).toEqual(['first', 'own']);
	});
});
