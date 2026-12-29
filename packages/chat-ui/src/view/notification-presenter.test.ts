import { describe, expect, test } from 'bun:test';
import { TaskAssignedNotificationDef } from 'dmg-ui/example';
import { TextBuilder } from '../message/text-builder';
import { NotificationPresenter } from './notification-presenter';

// Представление уведомления отдаёт канал два чтения: `formatted` — то, что
// покажет беседа, и `text` — видимые слова для сравнения в тестах. Строка
// представления — буквальная: данные в ней разметкой не становятся.

/** Данные с тем, что в разметке было бы стилем, тегом и ссылкой. */
const RAW = '**x** <b>y</b> [z](https://example.org)';

const Plain = NotificationPresenter.for(
  TaskAssignedNotificationDef,
  ({ title }) => `Задача: ${title}`,
);
const Formatted = NotificationPresenter.for(
  TaskAssignedNotificationDef,
  ({ title }) =>
    new TextBuilder().bold('Задача:').text(' ').text(title).build(),
);

describe('NotificationPresenter', () => {
  test('оформленный вид: formatted — фрагментами представления, text — видимыми словами', () => {
    expect(Formatted.formatted({ title: 'Хлеб' })).toStrictEqual([
      { text: 'Задача:', styles: ['bold'] },
      { text: ' Хлеб', styles: [] },
    ]);
    expect(Formatted.text({ title: 'Хлеб' })).toBe('Задача: Хлеб');
  });

  test('вид строкой: formatted — один фрагмент без стилей, разметка из данных знаками; text — та же строка', () => {
    expect(Plain.formatted({ title: RAW })).toStrictEqual([
      { text: `Задача: ${RAW}`, styles: [] },
    ]);
    expect(Plain.text({ title: RAW })).toBe(`Задача: ${RAW}`);
  });

  test('разметка из данных в оформленном виде — знаками, без стилей и ссылки', () => {
    expect(Formatted.formatted({ title: RAW })).toStrictEqual([
      { text: 'Задача:', styles: ['bold'] },
      { text: ` ${RAW}`, styles: [] },
    ]);
  });

  test('данные не по схеме — бросок text', () => {
    expect(() => Plain.text({ title: 1 })).toThrow('Invalid type');
  });

  test('данные не по схеме — бросок formatted', () => {
    expect(() => Plain.formatted({ title: 1 })).toThrow('Invalid type');
  });
});
