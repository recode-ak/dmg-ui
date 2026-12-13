import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import { PlugShow } from '../../manifest/plug-show';

// UI-47: путь `at` места на экране ведёт в `data` экрана к показу вклада
// (объект по форме `PlugShow.schema(socket)`) или к списку показов.
// Перебор сочетаний договора, часть `at`: объект, массив, не туда.

const socket = UiScene.socket({ take: v.object({ count: v.number() }) });
const show = PlugShow.schema(socket);

/** Строки UI-47 у экрана `host` с данными `data` и местом по пути `path`. */
const lines = (data: v.GenericSchema, path = 'parts') =>
  new UiScene({
    screens: [
      UiScene.screen('host', { data, sockets: [{ socket, at: path }] }),
    ],
    sockets: [socket],
  })
    .report()
    .rule('UI-47');

const HEAD = 'UI-47: экран miniUi/todo/host, место miniUi/todo/part';

describe('UI-47: путь места на экране ведёт к показу вклада', () => {
  test('один показ — нарушений нет', () => {
    expect(lines(v.object({ parts: show }))).toEqual([]);
  });

  test('список показов — нарушений нет', () => {
    expect(lines(v.object({ parts: v.array(show) }))).toEqual([]);
  });

  test('показ может отсутствовать (nullable, optional) и лежать глубже — нарушений нет', () => {
    expect(
      lines(
        v.object({
          box: v.object({ parts: v.nullable(show) }),
          extra: v.optional(show),
        }),
        'box.parts',
      ),
    ).toEqual([]);
  });

  test('путь не туда — к строке, к массиву строк', () => {
    expect(lines(v.object({ parts: v.string() }))).toEqual([
      `${HEAD}: путь parts ведёт не к показу места или списку показов`,
    ]);
    expect(lines(v.object({ parts: v.array(v.string()) }))).toEqual([
      `${HEAD}: путь parts ведёт не к показу места или списку показов`,
    ]);
  });

  test('пути нет в данных', () => {
    expect(lines(v.object({ parts: show }), 'missing')).toEqual([
      `${HEAD}: пути missing нет в данных экрана`,
    ]);
  });

  test('объект не по форме показа места — названы недостающие поля', () => {
    expect(
      lines(
        v.object({
          parts: v.object({ plug: v.string(), key: v.string() }),
        }),
      ),
    ).toEqual([
      `${HEAD}: путь parts ведёт к объекту не по форме показа места (нет полей: texts, variants, given, take, data)`,
    ]);
  });

  test('показ места без take там, где место берёт take — нет поля take', () => {
    const plain = PlugShow.schema(UiScene.socket());

    expect(lines(v.object({ parts: plain }))).toEqual([
      `${HEAD}: путь parts ведёт к объекту не по форме показа места (нет полей: take)`,
    ]);
  });

  test('экран без мест правило не смотрит', () => {
    expect(
      new UiScene({ screens: [UiScene.screen('plain')] })
        .report()
        .rule('UI-47'),
    ).toEqual([]);
  });

  test('место на уведомлении: путь — в данных уведомления; не туда — нарушение с уведомлением', () => {
    const report = (data: v.GenericSchema) =>
      new UiScene({
        screens: [],
        notifications: [
          UiScene.notification('caseOpened', {
            data,
            sockets: [{ socket, at: 'part' }],
          }),
        ],
        sockets: [socket],
        entries: {},
      })
        .report()
        .rule('UI-47');

    expect(report(v.object({ part: v.optional(show) }))).toEqual([]);
    expect(report(v.object({ part: v.string() }))).toEqual([
      'UI-47: уведомление miniUi/todo/caseOpened, место miniUi/todo/part: путь part ведёт не к показу места или списку показов',
    ]);
  });
});
