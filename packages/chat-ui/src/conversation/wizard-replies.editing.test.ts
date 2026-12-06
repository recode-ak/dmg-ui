import { describe, expect, test } from 'bun:test';
import { MemoryMessenger } from '../../testing';
import {
  ADDRESS,
  EDIT_INITIAL,
  editForm,
  PLACE,
  target,
} from '../../testing/wizard-form.fixture';
import type { MessageOption } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { Wizard } from '../wizard/wizard';
import type { RefIssuer } from './conversation.types';
import { WizardReplies } from './wizard-replies';

// Шаг мастера при правке (D-UI-149): поле человеку уже знакомо — «Подсказка»,
// «Пример» и «Пределы» не показываются, «Сейчас» есть всегда: пустое значение
// — «не задано». Остаётся то, без чего не ввести: «Формат» даты, «Можно
// несколько» набора, подсказка секрета. Шаг создания — прежний, его строки
// закрыты снимками `wizard-replies.test.ts`.

const EDITING = MemoryMessenger.editing().capabilities;

/** Выдаватель ссылок-заглушек: текст шага от ссылок не зависит. */
const issuer = (): RefIssuer => {
  let n = 0;
  return {
    option: (label): MessageOption => {
      n += 1;
      return { ref: `r${n}`, label };
    },
  };
};

/** Правка «Заявки» на шаге `steps` (с нуля): начальные — `initial`. */
const editAt = (
  steps: number,
  initial: Readonly<Record<string, unknown>> = EDIT_INITIAL,
): Wizard => {
  const wizard = Wizard.start(
    3,
    2,
    ADDRESS,
    target('edit'),
    editForm(true, initial),
  );
  for (let step = 0; step < steps; step += 1) wizard.next();
  return wizard;
};

/** Строки текста шага. */
const linesOf = (wizard: Wizard): string[] =>
  PlainText.of(
    new WizardReplies(issuer(), EDITING).step(wizard, PLACE).text,
  ).split('\n');

const startsWith = (lines: readonly string[], head: string) =>
  lines.some((line) => line.startsWith(head));

describe('Мастер — шаг при правке (D-UI-149)', () => {
  test('поле со значением: «Сейчас», без «Подсказки», «Примера» и «Пределов»', () => {
    const lines = linesOf(editAt(0));

    expect(lines).toContain('Сейчас: Помыть полы');
    expect(startsWith(lines, 'Подсказка:')).toBe(false);
    expect(startsWith(lines, 'Пример:')).toBe(false);
    expect(startsWith(lines, 'Пределы:')).toBe(false);
  });

  test('пустое значение: «Сейчас: не задано»', () => {
    const { comment: _, ...initial } = EDIT_INITIAL;

    expect(linesOf(editAt(4, initial))).toContain('Сейчас: не задано');
  });

  test('дата: «Формат» остаётся — без него не ввести, «Примера» нет', () => {
    const lines = linesOf(editAt(3));

    expect(startsWith(lines, 'Формат:')).toBe(true);
    expect(startsWith(lines, 'Пример:')).toBe(false);
  });

  test('набор: «Можно несколько» остаётся — так понятно, что выбор не один', () => {
    expect(startsWith(linesOf(editAt(2)), 'Можно несколько')).toBe(true);
  });
});
