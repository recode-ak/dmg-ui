import { describe, expect, test } from 'bun:test';
import type { ConversationSignal, RefTarget } from './conversation.types';
import { LatePresses } from './late-presses';
import { RefTable } from './ref-table';

const SCREEN = 'ui/module/talk';

/** Таблица и «последний показ» с кнопками `shown`; `show` — новый вид. */
const scene = () => {
  const refs = new RefTable('ep001');
  let view: readonly string[] = [];
  const presses = new LatePresses(refs, {
    talkView: () => ({ screen: SCREEN, refs: view }),
  });
  const show = (...targets: RefTarget[]) => {
    view = targets.map((target) => refs.add(target));
    return view;
  };
  const signal = (
    kind: 'press' | 'text' | 'help',
    ref = '',
    sender = 'u',
  ): ConversationSignal => {
    const head = { id: 's', peer: 'p', sender };
    if (kind === 'press') return { ...head, kind, ref, press: 'p' };
    return kind === 'text'
      ? { ...head, kind, text: 'вопрос' }
      : { ...head, kind };
  };
  const late = (ref: string, sender?: string) =>
    presses.arrive(signal('press', ref, sender)).late;
  return { presses, show, signal, late };
};

const row = (input: unknown, at = 1): RefTarget => ({
  kind: 'row',
  screen: at,
  revision: at,
  action: 'done',
  input,
  label: `ряд ${at}`,
});

describe('LatePresses', () => {
  test.each<[string, RefTarget, RefTarget]>([
    ['строка', row({ id: 1 }), row({ id: 1 }, 2)],
    [
      'локальное действие',
      { kind: 'local', screen: 1, revision: 1, local: 'more', label: 'Ещё' },
      { kind: 'local', screen: 2, revision: 3, local: 'more', label: 'Ещё' },
    ],
    [
      '«Назад»',
      { kind: 'back', screen: 1, label: 'Назад' },
      { kind: 'back', screen: 2, label: 'Назад' },
    ],
  ])('%s: после ответа — такая же кнопка нового вида', (_, before, after) => {
    const s = scene();
    const [old = ''] = s.show(before);
    s.presses.arrive(s.signal('text'));
    const late = s.late(old);
    const [, fresh] = s.show(row({ id: 9 }, 2), after);

    expect(late?.screen).toBe(SCREEN);
    expect(late && s.presses.renewed(late)).toBe(fresh ?? 'нет');
  });

  test('строка с другими параметрами — не та', () => {
    const s = scene();
    const [old = ''] = s.show(row({ id: 1 }));
    s.presses.arrive(s.signal('text'));
    const late = s.late(old);
    s.show(row({ id: 2 }, 2));

    expect(late && s.presses.renewed(late)).toBeUndefined();
  });

  test('прочие кнопки не запоминаются', () => {
    const s = scene();
    const [home = ''] = s.show({ kind: 'home', label: 'В начало' });
    s.presses.arrive(s.signal('text'));

    expect(s.late(home)).toBeUndefined();
  });

  test('отмечается первое нажатие кнопки, не второе', () => {
    const s = scene();
    const [old = ''] = s.show(row({ id: 1 }));
    s.presses.arrive(s.signal('text'));

    expect(s.late(old)).toBeDefined();
    expect(s.late(old)).toBeUndefined();
  });

  test('без вопроса в работе нажатие обычное', () => {
    const s = scene();
    const [old = ''] = s.show(row({ id: 1 }));
    s.presses.arrive(s.signal('help'));

    expect(s.late(old)).toBeUndefined();
    s.presses.arrive(s.signal('text')).answered();
    expect(s.late(old)).toBeUndefined();
  });

  test('очередь вопросов опустела — отметки забыты', () => {
    const s = scene();
    const [old = ''] = s.show(row({ id: 1 }));
    const first = s.presses.arrive(s.signal('text'));
    const second = s.presses.arrive(s.signal('text'));
    s.late(old);

    first.answered();
    expect(s.late(old)).toBeUndefined();
    second.answered();
    s.presses.arrive(s.signal('text'));

    expect(s.late(old)).toBeDefined();
  });

  test('чужое нажатие отметки владельца не занимает', () => {
    const s = scene();
    const [old = ''] = s.show(row({ id: 1 }));
    s.presses.arrive(s.signal('text'));
    s.late(old, 'чужой');

    expect(s.late(old)).toBeDefined();
  });

  test('та же кнопка нового вида, пока очередь не опустела, — не отмечается', () => {
    const s = scene();
    const [old = ''] = s.show(row({ id: 1 }));
    s.presses.arrive(s.signal('text'));
    s.presses.arrive(s.signal('text'));
    s.late(old);
    const [fresh = '', other = ''] = s.show(
      row({ id: 1 }, 2),
      row({ id: 2 }, 2),
    );

    expect(s.late(fresh)).toBeUndefined();
    expect(s.late(other)).toBeDefined();
  });
});
