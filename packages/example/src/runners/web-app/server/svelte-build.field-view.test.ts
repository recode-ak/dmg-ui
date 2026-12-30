import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import type { FieldModel } from '../../../frontend/web-app-kit/screen-model.types';
import { svelteRender } from './svelte-render.fixture';

const view = await svelteRender(
  resolve(import.meta.dir, '../../../frontend/web-app-kit/FieldView.svelte'),
);

const field = (over: Partial<FieldModel> = {}): string =>
  view.render({
    field: {
      key: 'r-1:code',
      name: 'code',
      label: 'Код',
      hint: undefined,
      value: '',
      issues: [],
      widget: 'text',
      binding: {},
      required: true,
      readonly: false,
      disabled: false,
      ...over,
    },
  });

describe('FieldView — разметка поля Svelte', () => {
  it('секрет, пока ответ идёт, только читается', () => {
    expect(field({ widget: 'secret' })).not.toContain('readonly');
    expect(field({ widget: 'secret', readonly: true })).toContain('readonly');
  });

  it.each(['text', 'textarea', 'select', 'secret', 'checkbox', 'radio'])(
    'поле недоступной формы не правится: %s',
    (widget) => {
      const binding = {
        choices: [{ label: 'а', value: 'a', chosen: false }],
      } as never;

      expect(field({ widget, binding })).not.toContain('disabled');
      expect(field({ widget, binding, disabled: true })).toContain('disabled');
    },
  );

  it('вариант сверх предела — aria-disabled с причиной, прочий — нет', () => {
    const html = field({
      widget: 'checkboxes',
      binding: {
        choices: [
          { label: 'а', value: 'a', chosen: true },
          {
            label: 'б',
            value: 'b',
            chosen: false,
            blocked: 'Не больше одного',
          },
        ],
      } as never,
    });
    const [first, second] = html.match(/<input[^>]*>/g) ?? [];

    expect(first).not.toContain('aria-disabled');
    expect(second).toContain('aria-disabled="true"');
    expect(second).toContain('title="Не больше одного"');
  });
});
