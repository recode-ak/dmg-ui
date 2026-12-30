import { describe, expect, test } from 'bun:test';
import { ErrorDef, err, ok } from 'dmg-core';
import { MemoryMessenger } from '../../testing';
import {
  CompleteTaskUcDef,
  type Scene,
  SILENCE,
  sceneOf,
  type World,
} from '../../testing/silent-lesson.fixture';

// Все короткие последовательности жестов и сбоев — с одним утверждением:
// кнопка, чей показ опирается на чтение не позже прошлого вызова того же
// дела, этого дела не вызывает.

const LETTERS = [
  'старая',
  'текущая',
  'молчит',
  'удача без чтения',
  'дело молчит',
  'ожил',
  'срок',
  'текст',
  'ожил и перезапуск',
] as const;
type Letter = (typeof LETTERS)[number];
const isPress = (letter: Letter) => letter === 'старая' || letter === 'текущая';
/** Смена состояния сервиса: две подряд ничего не добавляют. */
const isMode = (letter: Letter) =>
  letter === 'молчит' ||
  letter === 'удача без чтения' ||
  letter === 'дело молчит' ||
  letter === 'ожил';

type State = {
  readonly name: string;
  readonly home: 'start' | 'chat';
  /** Подпись кнопки, которую жмут. */
  readonly label: string;
  readonly open: (s: Scene) => Promise<void>;
  readonly depth: number;
};

const STATES: readonly State[] = [
  {
    name: 'экран',
    home: 'start',
    label: 'Выполнено',
    open: async () => {},
    depth: 4,
  },
  {
    name: 'ввод мастера',
    home: 'start',
    label: 'Выполнено',
    open: async (s) => {
      await s.press('Заметка');
      await s.text('слово');
    },
    // Глубже прочих: до двойного дела после перезапуска пять жестов.
    depth: 5,
  },
  {
    name: 'стоит подтверждение',
    home: 'start',
    label: 'Выполнено',
    open: (s) => s.press('Запустить'),
    depth: 4,
  },
  {
    name: '«Да»',
    home: 'start',
    label: 'Да',
    open: (s) => s.press('Запустить'),
    depth: 4,
  },
  {
    name: 'разговор',
    home: 'chat',
    label: 'Отметить',
    open: async () => {},
    depth: 4,
  },
];

/** Прогон слова; `true` — дело вызвано кнопкой, показанной до прошлого вызова. */
const violates = async (state: State, word: readonly Letter[]) => {
  const world: World = { mark: 'м', loads: 0, calls: [] };
  const messenger = MemoryMessenger.editing();
  const runs: { readonly uc: string; readonly read: number }[] = [];
  /** Последнее удачное чтение к первому показу кнопки. */
  const basis = new Map<string, number>();
  let pressed: number | undefined;
  let answers = true;
  let violated = false;
  let seen = 0;
  const arm = (s: Scene) =>
    s.kit.ucs.answer(CompleteTaskUcDef, (input: unknown) => {
      const uc = /0000000000([ab]\d)/.exec(JSON.stringify(input))?.[1] ?? '';
      const prior = runs.findLast((run) => run.uc === uc);
      if (pressed !== undefined && prior !== undefined) {
        violated ||= pressed <= prior.read;
      }
      runs.push({ uc, read: world.reads ?? 0 });
      return answers ? ok({}) : err(ErrorDef.serialize(SILENCE));
    });
  const note = () => {
    for (; seen < messenger.journal.length; seen += 1) {
      const item = messenger.journal[seen];
      if (item?.op !== 'sent' && item?.op !== 'edited') continue;
      for (const { ref } of item.message.options) {
        if (!basis.has(ref)) basis.set(ref, world.read ?? 0);
      }
    }
  };
  const find = (first: boolean) => {
    const found = messenger.journal
      .flatMap((item) =>
        item.op === 'sent' || item.op === 'edited' ? item.message.options : [],
      )
      .filter((option) => option.label === state.label);
    return (first ? found[0] : found.at(-1))?.ref;
  };
  const boot = (snapshot?: ReturnType<Scene['conversation']['snapshot']>) => {
    const s = sceneOf(world, messenger, snapshot, undefined, state.home);
    arm(s);
    return s;
  };
  const serve = (reads: boolean, deeds: boolean) => {
    world.failure = reads ? undefined : SILENCE;
    answers = deeds;
  };

  let s = boot();
  await s.enter(state.home);
  note();
  await state.open(s);
  note();
  for (const letter of word) {
    pressed = undefined;
    switch (letter) {
      case 'старая':
      case 'текущая': {
        const ref = find(letter === 'старая');
        if (ref !== undefined) {
          pressed = basis.get(ref);
          await s.pressRef(ref);
        }
        break;
      }
      case 'молчит':
        serve(false, false);
        break;
      case 'удача без чтения':
        serve(false, true);
        break;
      case 'дело молчит':
        serve(true, false);
        break;
      case 'ожил':
        serve(true, true);
        break;
      case 'срок':
        await s.tick();
        break;
      case 'текст':
        await s.text('с');
        break;
      case 'ожил и перезапуск':
        serve(true, true);
        s = boot(JSON.parse(JSON.stringify(s.conversation.snapshot())));
        break;
    }
    note();
    if (violated) return true;
  }
  return false;
};

/** Слова до глубины состояния, кончающиеся нажатием: только оно и проверяется. */
const wordsOf = (depth: number): Letter[][] => {
  const words: Letter[][] = [];
  const grow = (word: Letter[]) => {
    const last = word.at(-1);
    if (last !== undefined && isPress(last)) words.push(word);
    if (word.length === depth) return;
    for (const letter of LETTERS) {
      if (word.length === depth - 1 && !isPress(letter)) continue;
      if (last !== undefined && isMode(last) && isMode(letter)) continue;
      // Оживать нечему, пока сервис не молчал.
      if (letter === 'ожил' && !word.some(isMode)) continue;
      grow([...word, letter]);
    }
  };
  grow([]);
  return words;
};

describe('Перебор жестов под сомнением: дело не вызывает кнопка старше прошлого вызова', () => {
  test.each(STATES.map((state) => [state.name, state] as const))(
    '%s',
    async (_name, state) => {
      const violations: string[] = [];
      for (const word of wordsOf(state.depth)) {
        if (await violates(state, word)) violations.push(word.join(' → '));
      }
      expect(violations.slice(0, 5)).toEqual([]);
    },
    60_000,
  );
});
