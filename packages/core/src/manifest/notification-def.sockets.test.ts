import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { PlugShow } from './plug-show';

const SectionSocketDef = UiScene.socket({ name: 'section' });

describe('NotificationDef — место вклада', () => {
  test('место на уведомлении: место и путь показа; в форме — имя места и путь', () => {
    const def = UiScene.notification('caseOpened', {
      data: v.object({
        section: v.optional(PlugShow.schema(SectionSocketDef)),
      }),
      sockets: [{ socket: SectionSocketDef, at: 'section' }],
    });

    expect(def.sockets).toEqual([{ socket: SectionSocketDef, at: 'section' }]);
    expect(def.normalize().sockets).toEqual([
      { socket: 'section', at: 'section' },
    ]);
  });

  test('без мест — пусто, ключа в форме нет', () => {
    const def = UiScene.notification('plain');

    expect(def.sockets).toEqual([]);
    expect(def.normalize()).not.toHaveProperty('sockets');
  });

  test('путь места пустой или с пустым шагом — бросок с именами уведомления и места', () => {
    expect(() =>
      UiScene.notification('broken', {
        sockets: [{ socket: SectionSocketDef, at: 'a..b' }],
      }),
    ).toThrow('Уведомление broken, место section: путь «a..b»');
  });

  test('одно место дважды на уведомлении — бросок с именами уведомления и места', () => {
    expect(() =>
      UiScene.notification('twice', {
        sockets: [
          { socket: SectionSocketDef, at: 'a' },
          { socket: SectionSocketDef, at: 'b' },
        ],
      }),
    ).toThrow('Уведомление twice: место section дважды');
  });
});
