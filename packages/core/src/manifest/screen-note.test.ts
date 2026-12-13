import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { ScreenDef } from './screen-def';

const NotedScreenDef = ScreenDef.define({
  name: 'noted',
  label: 'Экран с заметками',
  description: 'Заметки после действия.',
  reads: [],
  data: v.object({}),
  notes: {
    saved: {
      label: 'Сохранено: «{title}».',
      description: 'Запись сохранена.',
      data: v.object({ title: v.string() }),
    },
    late: { label: 'Уже сделано.', description: 'Кто-то успел раньше.' },
  },
});
const { saved, late } = NotedScreenDef.notes;

describe('ScreenNote', () => {
  test('with() по схеме — значение заметки с экраном, именем и данными', () => {
    expect(saved.with({ title: 'Хлеб' })).toEqual({
      screen: NotedScreenDef,
      note: 'saved',
      data: { title: 'Хлеб' },
    });
  });

  test('заметка без схемы данных — значение без данных', () => {
    expect(late.with()).toEqual({ screen: NotedScreenDef, note: 'late' });
  });

  test('данные не по схеме — бросок с именем заметки', () => {
    expect(() => saved.with({ title: 7 })).toThrow('noted.saved');
  });

  test('текст — подпись с подстановками из данных; пустой — undefined', () => {
    expect(saved.text({ title: 'Хлеб' })).toBe('Сохранено: «Хлеб».');
    expect(late.text(undefined)).toBe('Уже сделано.');
    const Blank = ScreenDef.define({
      name: 'blankNote',
      label: 'Экран с пустой заметкой',
      description: 'Заметка из одной подстановки.',
      reads: [],
      data: v.object({}),
      notes: {
        who: {
          label: '{name}',
          description: 'Имя.',
          data: v.object({ name: v.optional(v.string()) }),
        },
      },
    });
    expect(Blank.notes.who.text({})).toBeUndefined();
  });

  test('нормализованная форма — тексты и JSON Schema данных', () => {
    expect(late.normalize()).toEqual({
      name: 'late',
      label: 'Уже сделано.',
      description: 'Кто-то успел раньше.',
      data: undefined,
    });
    expect(saved.normalize().data).toMatchObject({ type: 'object' });
  });

  test('экран: схемы заметок в schemas(), заметки в normalize()', () => {
    expect(NotedScreenDef.schemas().map(([name]) => name)).toContain(
      'note.saved.data',
    );
    expect(NotedScreenDef.normalize().notes?.map((n) => n.name)).toEqual([
      'saved',
      'late',
    ]);
  });

  test('экран без заметок — ключа notes в нормализованной форме нет', () => {
    const Plain = ScreenDef.define({
      name: 'plainNotes',
      label: 'Экран без заметок',
      description: 'Заметок нет.',
      reads: [],
      data: v.object({}),
    });
    expect(Plain.notes).toEqual({});
    expect(Plain.normalize()).not.toHaveProperty('notes');
  });

  test('значение F.secret в бросок не попадает (ERR-07)', () => {
    const Secret = ScreenDef.define({
      name: 'secretNote',
      label: 'Экран с секретом в заметке',
      description: 'Заметка несёт код.',
      reads: [],
      data: v.object({}),
      notes: {
        code: {
          label: 'Код принят.',
          description: 'Код.',
          data: v.object({
            code: v.pipe(F.secret(v.string()), v.regex(/^[A-Z]{4}$/)),
          }),
        },
      },
    });
    expect(() => Secret.notes.code.with({ code: 'tajna-42' })).not.toThrow(
      'tajna-42',
    );
  });
});
