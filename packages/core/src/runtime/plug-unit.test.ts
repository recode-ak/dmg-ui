import { describe, expect, test } from 'bun:test';
import { MovesPlugCode, MovesPlugDef } from '../../testing/ui-plug.fixture';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import { CodeDefect } from '../screen/code-defect';
import type { PlugCode } from '../screen/plug-code';
import { PlugUnit } from './plug-unit';

// Сверка кода вклада с Def при создании юнита: карты кода — только по
// вариантам Def и их виду, у каждого перехода — адрес.

/**
 * Код вклада «переходы» без типа вклада, как его отдаёт реестр кода;
 * `maps` — подмена карт (ошибки, которых не пускают типы).
 */
const codeWith = (
  maps: Record<string, unknown> = {},
): PlugCode<AnyPlugDef, never> =>
  Object.assign(new MovesPlugCode(), maps) as unknown as PlugCode<
    AnyPlugDef,
    never
  >;

describe('PlugUnit — сверка кода с Def', () => {
  test('код по Def — юнит создан', () => {
    expect(() => new PlugUnit(MovesPlugDef, codeWith())).not.toThrow();
  });

  test.each([
    // карты кода → текст броска
    [{ go: {} }, 'Вклад moves: код вклада не задал go варианту-переходу open'],
    [
      { go: { open: () => undefined, rename: () => undefined } },
      'Вклад moves: код вклада задал go варианту rename вида press',
    ],
    [
      { commands: { open: () => ({}) } },
      'Вклад moves: код вклада задал command варианту open вида go',
    ],
    [
      { availability: { missing: () => ({ kind: 'available' }) } },
      'Вклад moves: код вклада задал availability варианту missing, которого нет в Def',
    ],
    [
      { choices: { missing: () => ({}) } },
      'Вклад moves: код вклада задал choices варианту missing, которого нет в Def',
    ],
    [
      { defaults: { missing: () => ({}) } },
      'Вклад moves: код вклада задал defaults варианту missing, которого нет в Def',
    ],
  ] as const)('%o → бросок', (maps, text) => {
    const make = () => new PlugUnit(MovesPlugDef, codeWith(maps));

    expect(make).toThrow(CodeDefect);
    expect(make).toThrow(text);
  });
});
