import { describe, expect, it } from 'vitest';
import { applyChanges, type Collections } from '../src/lib/useWorkspace';

const empty = (): Collections =>
  ({ projects: [], boards: [], nodes: [], edges: [], roomMessages: [], files: [], connectors: [], threads: [], contextDocs: [], blueprints: [], tasks: [], feedback: [], themes: [] }) as unknown as Collections;

describe('client change merge', () => {
  it('prepends new tasks, appends new nodes, replaces in place and deletes', () => {
    let cols = empty();
    cols = applyChanges(cols, [
      { collection: 'tasks', op: 'upsert', item: { id: 'T-1' } },
      { collection: 'tasks', op: 'upsert', item: { id: 'T-2' } },
      { collection: 'nodes', op: 'upsert', item: { id: 'n1' } },
      { collection: 'nodes', op: 'upsert', item: { id: 'n2' } },
    ]);
    expect(cols.tasks.map((t) => t.id)).toEqual(['T-2', 'T-1']);
    expect(cols.nodes.map((n) => n.id)).toEqual(['n1', 'n2']);
    cols = applyChanges(cols, [
      { collection: 'nodes', op: 'upsert', item: { id: 'n1', title: 'moved' } as never },
      { collection: 'tasks', op: 'delete', id: 'T-1' },
    ]);
    expect(cols.nodes.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect((cols.nodes[0] as unknown as { title: string }).title).toBe('moved');
    expect(cols.tasks.map((t) => t.id)).toEqual(['T-2']);
  });

  it('returns the same object when nothing changed', () => {
    const cols = empty();
    expect(applyChanges(cols, [])).toBe(cols);
  });
});
