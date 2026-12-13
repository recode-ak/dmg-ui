import { describe, expect, test } from 'bun:test';
import { toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { SocketDef } from './socket-def';

const GIVEN = v.object({ userId: v.string() });

const SectionSocketDef = SocketDef.define({
  name: 'section',
  label: 'Раздел',
  description: 'Раздел сводки от другого модуля.',
  given: GIVEN,
  texts: {
    title: {
      label: 'Заголовок',
      description: 'Первая строка раздела.',
      required: true,
    },
    lines: { label: 'Строки', description: 'Сведения.', many: true },
  },
  variants: 'any',
});

describe('SocketDef', () => {
  test('форма: given, тексты договора, свободные варианты; без take ключа нет', () => {
    expect(SectionSocketDef.normalize()).toEqual({
      dmg: 'socket',
      name: 'section',
      label: 'Раздел',
      description: 'Раздел сводки от другого модуля.',
      visible: false,
      given: toJsonSchema(GIVEN),
      texts: [
        {
          name: 'title',
          label: 'Заголовок',
          description: 'Первая строка раздела.',
          required: true,
        },
        {
          name: 'lines',
          label: 'Строки',
          description: 'Сведения.',
          many: true,
        },
      ],
      variants: 'any',
    });
    expect(SectionSocketDef.take).toBeUndefined();
  });

  test('именованные варианты и take — в форме и схемах', () => {
    const def = SocketDef.define({
      name: 'case',
      label: 'Дело',
      description: 'Дело владельца.',
      given: v.object({ refs: v.string() }),
      take: v.object({ who: v.string() }),
      texts: {},
      variants: { finish: { kind: 'go', required: true } },
    });

    expect(def.normalize()).toMatchObject({
      take: { type: 'object' },
      variants: [{ name: 'finish', kind: 'go', required: true }],
    });
    expect(def.schemas().map(([name]) => name)).toEqual(['given', 'take']);
  });
});
