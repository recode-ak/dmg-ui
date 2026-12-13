import { describe, expect, test } from 'bun:test';
import type { PlugShow } from 'dmg-ui';
import { PlugSections } from './plug-sections';
import type { ScreenControls } from './region-model.types';

// Раздел другого модуля на странице: строки показа, кнопки и формы его
// вариантов из управления экрана, ссылки — из показа.

const SHOW: PlugShow = {
  plug: 'tasksSection',
  key: 'tasks',
  texts: { title: '📋 Мои задачи', lines: ['Открытых: 2'] },
  variants: [
    {
      action: 'tasksSection.completeAll',
      label: '✅ Все',
      effect: 'выполнит 2',
    },
    {
      action: 'tasksSection.add',
      label: '➕ Добавить',
      effect: 'добавит',
      disabled: 'Слишком много задач',
    },
    {
      action: 'tasksSection.site',
      label: '🔗 Сайт',
      effect: '',
      link: 'https://example.org/t',
    },
  ],
  given: {},
  data: {},
};

const FORM = {
  kind: 'action',
  name: 'tasksSection.add',
  label: '➕ Добавить',
  available: false,
  enabled: false,
  primary: false,
  fields: [],
  issues: [],
  shape: '',
} as const;

const CONTROLS: ScreenControls = {
  actions: [
    { name: 'close', label: 'Закрыть', enabled: true },
    { name: 'tasksSection.completeAll', label: '✅ Все', enabled: true },
  ],
  forms: [FORM],
  links: [],
  blocks: [],
};

describe('PlugSections', () => {
  test('строки — тексты и «подпись — что будет»; отключённый — пометка и причина; пустое «что будет» — подпись', () => {
    expect(PlugSections.section(SHOW, CONTROLS).lines).toEqual([
      '📋 Мои задачи',
      'Открытых: 2',
      '✅ Все — выполнит 2',
      '🚫 ➕ Добавить — Слишком много задач',
      '🔗 Сайт',
    ]);
  });

  test('кнопки и формы — только варианты показа; ссылки — из показа', () => {
    const section = PlugSections.section(SHOW, CONTROLS);

    expect(section.actions.map((action) => action.name)).toEqual([
      'tasksSection.completeAll',
    ]);
    expect(section.forms).toEqual([FORM]);
    expect(section.links).toEqual([
      { label: '🔗 Сайт', href: 'https://example.org/t' },
    ]);
  });
});
