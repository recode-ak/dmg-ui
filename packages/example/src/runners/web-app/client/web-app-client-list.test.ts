import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { svelteRender } from '../server/svelte-render.fixture';

const view = await svelteRender(
  resolve(
    import.meta.dir,
    '../../../frontend/todo/web-app/TaskListView.svelte',
  ),
);

/** Две открытые задачи: у первой — «Сейчас», вторая — в «Потом». */
const several = (idle: boolean): string => {
  const rows = ['a', 'b'].map((key) => ({
    key,
    title: key,
    actions: [],
    pick: { label: key, value: key, chosen: false, idle, busy: false },
  }));
  return (
    view
      .render({
        model: {
          status: 'shown',
          facts: [],
          forms: [],
          issues: [],
          links: [],
          rows: [],
          items: { none: '', rows },
        },
        session: {},
        memory: {},
      })
      .match(/<button[^>]*data-open="several"[^>]*>/)?.[0] ?? 'нет кнопки'
  );
};

describe('список задач — «Выполнить несколько»', () => {
  it('отметки нажать нельзя — кнопка погашена, как соседние', () => {
    expect(several(true)).toContain('aria-disabled="true"');
  });

  it('отметки работают — кнопка обычная', () => {
    expect(several(false)).toContain('data-open="several"');
    expect(several(false)).not.toContain('aria-disabled="true"');
  });
});
