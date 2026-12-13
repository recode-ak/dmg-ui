import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { PlugShow } from './plug-show';
import { ScreenDef } from './screen-def';
import { SocketDef } from './socket-def';

const SectionSocketDef = SocketDef.define({
  name: 'section',
  label: 'Раздел',
  description: 'Раздел сводки от другого модуля.',
  given: v.object({}),
  texts: {},
  variants: 'any',
});

describe('ScreenDef — место вклада', () => {
  test('место на экране: место и путь показа; в форме — имя места и путь', () => {
    const def = ScreenDef.define({
      name: 'summary',
      label: 'Сводка',
      description: 'Сводка с разделами.',
      reads: [],
      data: v.object({ sections: v.array(PlugShow.schema(SectionSocketDef)) }),
      sockets: [{ socket: SectionSocketDef, at: 'sections' }],
    });

    expect(def.sockets).toEqual([{ socket: SectionSocketDef, at: 'sections' }]);
    expect(def.normalize().sockets).toEqual([
      { socket: 'section', at: 'sections' },
    ]);
  });

  test('без мест — пусто, ключа в форме нет', () => {
    const def = ScreenDef.define({
      name: 'plain',
      label: 'Экран',
      description: 'Без мест.',
      reads: [],
      data: v.object({}),
    });

    expect(def.sockets).toEqual([]);
    expect(def.normalize()).not.toHaveProperty('sockets');
  });

  test('путь места пустой или с пустым шагом — бросок с именами экрана и места', () => {
    expect(() =>
      ScreenDef.define({
        name: 'broken',
        label: 'Экран',
        description: 'Пустой шаг пути.',
        reads: [],
        data: v.object({}),
        sockets: [{ socket: SectionSocketDef, at: 'a..b' }],
      }),
    ).toThrow('Экран broken, место section: путь «a..b»');
  });

  test('одно место дважды на экране — бросок с именами экрана и места', () => {
    expect(() =>
      ScreenDef.define({
        name: 'twice',
        label: 'Экран',
        description: 'Место дважды.',
        reads: [],
        data: v.object({
          a: v.array(PlugShow.schema(SectionSocketDef)),
          b: v.array(PlugShow.schema(SectionSocketDef)),
        }),
        sockets: [
          { socket: SectionSocketDef, at: 'a' },
          { socket: SectionSocketDef, at: 'b' },
        ],
      }),
    ).toThrow('Экран twice: место section дважды');
  });
});
