import { describe, expect, test } from 'bun:test';
import type { PlugShow } from 'dmg-ui';
import { PlugLines } from './plug-lines';
import { VIEW_TEXTS } from './view.const';

// Строки показа вклада для представления сервиса в беседе: тексты показа по
// порядку (список — строками) и «подпись — что будет» вариантов.

const SHOW: PlugShow = {
  plug: 'tasksSection',
  key: 'tasks',
  texts: { title: '📋 Мои задачи', lines: ['Открытых: 2', 'Просрочена: 1'] },
  variants: [
    {
      action: 'tasksSection.completeAll',
      label: '✅ Выполнить все',
      effect: 'выполнит 2 задачи',
    },
    { action: 'tasksSection.open', label: '📖 Открыть', effect: '' },
  ],
  given: {},
  data: {},
};

describe('PlugLines', () => {
  test('тексты — строками по порядку, список раскрыт', () => {
    expect(PlugLines.texts(SHOW)).toEqual([
      '📋 Мои задачи',
      'Открытых: 2',
      'Просрочена: 1',
    ]);
  });

  test('варианты — «подпись — что будет»; пустое «что будет» — только подпись', () => {
    expect(PlugLines.variants(SHOW)).toEqual([
      '✅ Выполнить все — выполнит 2 задачи',
      '📖 Открыть',
    ]);
  });

  test('отключённый — пометка и причина вместо «что будет»', () => {
    const show: PlugShow = {
      ...SHOW,
      variants: [
        {
          action: 'tasksSection.completeAll',
          label: '✅ Выполнить все',
          effect: 'выполнит 2 задачи',
          disabled: 'Только чтение: изменения недоступны',
        },
      ],
    };

    expect(PlugLines.variants(show)).toEqual([
      `${VIEW_TEXTS.disabledMark} ✅ Выполнить все — Только чтение: изменения недоступны`,
    ]);
  });

  test('of — тексты, затем варианты', () => {
    expect(PlugLines.of(SHOW)).toEqual([
      ...PlugLines.texts(SHOW),
      ...PlugLines.variants(SHOW),
    ]);
  });
});
