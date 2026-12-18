import * as v from 'valibot';
import type { ChatCase } from './chat-case.types';
import { ClockShift } from './clock-shift';

/** Действия шага: у шага ровно одно. */
const ACTIONS = ['say', 'press', 'pressIn', 'path', 'clock'] as const;
/** Действия, после которых есть ответ на нажатие. */
const PRESSES = ['press', 'pressIn', 'path'] as const;
/** Ожидания по чату. */
const CHECKS = ['expect', 'absent', 'expectBtn', 'absentBtn', 'until'] as const;
/** Отрицательные ожидания: на «ничего не пришло» сходятся одни. */
const NEGATIVE = ['absent', 'absentBtn'] as const;
/** Положительный якорь шага для отрицательного ожидания (правило пары). */
const ANCHORS = ['expect', 'expectBtn', 'until', 'toast'] as const;

const text = v.pipe(v.string('ждём строку'), v.minLength(1, 'пустая строка'));
const texts = v.optional(
  v.union(
    [
      text,
      v.pipe(v.array(text, 'ждём список'), v.minLength(1, 'пустой список')),
    ],
    'ждём строку или список строк',
  ),
);

const StepSchema = v.pipe(
  v.strictObject(
    {
      who: v.optional(text),
      say: v.optional(text),
      press: v.optional(text),
      pressIn: v.optional(v.strictTuple([text, text], 'ждём [текст, подпись]')),
      path: v.optional(
        v.pipe(
          v.array(text, 'ждём список'),
          v.minLength(2, 'вход и хотя бы одно нажатие'),
        ),
      ),
      clock: v.optional(v.custom<string>(ClockShift.fits, ClockShift.FORM)),
      manual: v.optional(text),
      to: v.optional(text),
      expect: texts,
      absent: texts,
      expectBtn: texts,
      absentBtn: texts,
      until: texts,
      toast: v.optional(text),
    },
    'ждём объект шага',
  ),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return;
    const problem = ChatCaseSchema.combination(dataset.value);
    if (problem !== undefined) addIssue({ message: problem });
  }),
);

const CaseSchema = v.strictObject(
  {
    title: text,
    version: v.pipe(
      v.number('ждём целое ≥ 1'),
      v.integer('ждём целое ≥ 1'),
      v.minValue(1, 'ждём целое ≥ 1'),
    ),
    steps: v.pipe(
      v.array(StepSchema, 'ждём список шагов'),
      v.minLength(1, 'пустой список шагов'),
    ),
  },
  'ждём объект кейса',
);

/**
 * Схема языка кейса (D-UI-210) — общая у мира и панели: кейс — данные без
 * логики; функция, лишнее поле, значение не по схеме, неверное сочетание
 * полей шага — отказ до прогона с номером шага (с единицы) и полем.
 */
export class ChatCaseSchema {
  private constructor() {}

  /** Кейс, сверенный схемой; не прошёл — исключение `ChatCase: <место>: <что>`. */
  static parse(value: unknown): ChatCase {
    const parsed = v.safeParse(CaseSchema, value);
    if (parsed.success) return parsed.output as ChatCase;
    const issues = parsed.issues.map(
      (issue) =>
        `${ChatCaseSchema.place(v.getDotPath(issue))}: ${ChatCaseSchema.message(issue)}`,
    );
    throw new Error(`ChatCase: ${issues.join('; ')}`);
  }

  /** Сочетание полей шага, прошедшего схему полей; верно — `undefined`. */
  static combination(
    step: Readonly<Record<string, unknown>>,
  ): string | undefined {
    const has = (key: string) => step[key] !== undefined;
    if (ACTIONS.filter(has).length !== 1) {
      return 'ровно одно действие — say, press, pressIn, path или clock';
    }
    const pair =
      NEGATIVE.some(has) && !ANCHORS.some(has)
        ? 'правило пары: absent и absentBtn — только с expect, expectBtn, until или toast того же шага'
        : undefined;
    if (has('clock')) {
      if (has('who') || has('manual') || has('toast')) {
        return 'у шага часов нет who, manual и toast';
      }
      if (CHECKS.some(has) && !has('to')) {
        return 'у шага часов ожидания — только с to';
      }
      return pair;
    }
    if (!has('who')) return 'у действия человека нет who';
    if (has('toast') && !PRESSES.some(has)) {
      return 'toast — только у нажатия: press, pressIn, path';
    }
    return pair;
  }

  /** `steps.3.say` → `шаг 4, say`; корень — `кейс`. */
  private static place(path: string | null): string {
    if (path === null) return 'кейс';
    const step = /^steps\.(\d+)(?:\.(.+))?$/.exec(path);
    if (step === null) return path;
    const number = `шаг ${Number(step[1]) + 1}`;
    return step[2] === undefined ? number : `${number}, ${step[2]}`;
  }

  /** Лишнее поле строгого объекта — словами; прочее — сообщение схемы. */
  private static message(issue: v.BaseIssue<unknown>): string {
    return issue.type === 'strict_object' && issue.expected === 'never'
      ? 'лишнее поле'
      : issue.message;
  }
}
