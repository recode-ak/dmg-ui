import { describe, expect, it } from 'bun:test';
import type { ClientEnd, HelloContext } from 'dmg-ui/web-ui';
import { TabPerson } from './tab-person';
import type { WhoAmI } from './who-am-i';

type Incoming = Parameters<Parameters<ClientEnd['onMessage']>[0]>[0];

const ANNA = 'anna-uuid';
const BORIS = 'boris-uuid';

const context = (uuid?: string): HelloContext => ({
  locale: 'ru',
  timeZone: 'UTC',
  readOnly: false,
  delegate: false,
  ...(uuid === undefined ? {} : { subject: { uuid, roles: [] } }),
});

const end = (uuid?: string) => {
  const handlers: ((message: Incoming) => void)[] = [];
  const state = { closed: 0 };
  const made: ClientEnd = {
    context: context(uuid),
    send: () => {},
    onMessage: (handler) => {
      handlers.push(handler);
    },
    onBreak: () => {},
    close: () => {
      state.closed += 1;
    },
  };
  return {
    made,
    state,
    receive: (message: Incoming) => {
      for (const handler of handlers) handler(message);
    },
  };
};

const me = (who: 'user' | 'guest' | 'none', uuid?: string): WhoAmI => ({
  kind: 'answer',
  who,
  ...(uuid === undefined ? {} : { uuid }),
});

const tab = (person: string | undefined) => {
  const log: unknown[] = [];
  const answers: ((answer: WhoAmI) => void)[] = [];
  /** Отметки выхода: чьи `uuid` отмечены. */
  const marks = new Set<string>();
  const made = new TabPerson({
    person,
    uuidOf: (e) => (e.context.subject as { uuid: string } | undefined)?.uuid,
    who: () => {
      log.push('who');
      return new Promise<WhoAmI>((resolve) => answers.push(resolve));
    },
    attach: (next) => {
      log.push(['attach', next.context.subject === undefined]);
    },
    leave: (himself) => log.push(himself ? 'leave: вышел сам' : 'leave'),
    guest: async () => {
      log.push('guest');
    },
    signOut: () => log.push('signOut'),
    marked: (uuid) => marks.has(uuid),
  });
  return {
    made,
    log,
    marks,
    answer: async (answer: WhoAmI) => {
      answers.shift()?.(answer);
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    },
  };
};

describe('TabPerson — кто человек вкладки и первый конец', () => {
  it.each([
    ['есть в hello', ANNA, me('guest', 'g-1'), ANNA],
    ['нет в hello, /_me — вошедший', undefined, me('user', ANNA), ANNA],
    ['гость', undefined, me('guest', 'g-1'), undefined],
    ['никто — пропуск гостя взят следом', undefined, me('none'), undefined],
  ])('%s', (_name, hello, answer, person) => {
    expect(TabPerson.personOf(hello, answer)).toBe(person);
  });

  it('вошедший без субъекта в первом hello: конец закрыт; субъекта снова нет — принят', async () => {
    const t = tab(ANNA);
    const first = end();

    t.made.first(first.made);
    expect(first.state.closed).toBe(1);
    const second = end();
    void t.made.next(second.made);
    await t.answer(me('user', ANNA));

    expect(t.log).toEqual(['who', ['attach', true]]);
    expect(second.state.closed).toBe(0);
  });

  it.each([
    ['гостя', undefined, undefined],
    ['с субъектом', ANNA, ANNA],
  ])('первый конец %s остаётся', (_name, person, uuid) => {
    const first = end(uuid);

    tab(person).made.first(first.made);

    expect(first.state.closed).toBe(0);
  });
});

describe('TabPerson — другой человек в той же вкладке', () => {
  it('тот же человек — attach сразу, без /_me', () => {
    const t = tab(ANNA);

    void t.made.next(end(ANNA).made);

    expect(t.log).toEqual([['attach', false]]);
  });

  it.each([
    ['другой человек', ANNA, BORIS],
    ['человек вместо гостя', undefined, ANNA],
  ])('%s — attach не звали, уход один', (_name, person, next) => {
    const t = tab(person);

    void t.made.next(end(next).made);
    void t.made.next(end(next).made);
    void t.made.next(end(person).made);

    expect(t.log).toEqual(['leave']);
  });

  it('гость с новым номером — тот же гость: attach', () => {
    const t = tab(undefined);

    void t.made.next(end().made);

    expect(t.log).toEqual([['attach', true]]);
  });

  it.each([
    ['тот же человек', me('user', ANNA), ['attach', true]],
    ['другой человек', me('user', BORIS), 'leave'],
    ['гость', me('guest', 'g-1'), 'signOut'],
    ['никто', me('none'), 'signOut'],
  ])('субъекта нет, /_me: %s', async (_name, answer, expected) => {
    const t = tab(ANNA);

    void t.made.next(end().made);
    expect(t.log).toEqual(['who']);
    await t.answer(answer);

    expect(t.log).toEqual(['who', expected]);
  });

  it.each([['unreachable'], ['broken']] as const)(
    '/_me %s — ни attach, ни ухода; конец закрыт, чтобы спросить на следующем',
    async (kind) => {
      const t = tab(ANNA);
      const next = end();

      void t.made.next(next.made);
      await t.answer({ kind });

      expect(t.log).toEqual(['who']);
      expect(next.state.closed).toBe(1);
    },
  );

  it('пока ждали /_me, пришёл новый конец — ответ о прежнем не действует', async () => {
    const t = tab(ANNA);

    void t.made.next(end().made);
    void t.made.next(end(ANNA).made);
    await t.answer(me('user', BORIS));

    expect(t.log).toEqual(['who', ['attach', false]]);
  });

  it('context без субъекта во вкладке человека закрывает свой конец', () => {
    const own = end(ANNA);
    tab(ANNA).made.first(own.made);

    own.receive({ kind: 'context', context: context(ANNA) });
    expect(own.state.closed).toBe(0);
    own.receive({ kind: 'context', context: context() });

    expect(own.state.closed).toBe(1);
  });

  it('context без субъекта на переподключённом конце закрывает и его', () => {
    const next = end(ANNA);
    void tab(ANNA).made.next(next.made);

    next.receive({ kind: 'context', context: context() });

    expect(next.state.closed).toBe(1);
  });

  it('новый конец без субъекта у того же человека второй раз не закрывается; гостю context не мешает', async () => {
    const t = tab(ANNA);
    const next = end();
    void t.made.next(next.made);
    await t.answer(me('user', ANNA));
    expect(next.state.closed).toBe(0);

    const guest = end();
    tab(undefined).made.first(guest.made);
    guest.receive({ kind: 'context', context: context() });
    expect(guest.state.closed).toBe(0);
  });

  // Таблица ответов `/_me` после неудачной попытки соединения (D-UI-240).
  it.each([
    ['не дошло', ANNA, { kind: 'unreachable' } as const, []],
    ['5xx', undefined, { kind: 'broken' } as const, []],
    ['тот же человек', ANNA, me('user', ANNA), []],
    ['тот же гость', undefined, me('guest', 'g-2'), []],
    ['никто у гостя', undefined, me('none'), ['guest']],
    ['никто у человека', ANNA, me('none'), ['signOut']],
    ['гость у человека', ANNA, me('guest', 'g-1'), ['signOut']],
    ['другой человек', ANNA, me('user', BORIS), ['leave']],
    ['человек вместо гостя', undefined, me('user', ANNA), ['leave']],
  ])('неудачная попытка, /_me: %s', async (_name, person, answer, expected) => {
    const t = tab(person);

    void t.made.failed();
    await t.answer(answer);

    expect(t.log).toEqual(['who', ...expected]);
  });

  it('один запрос за раз; после ответа — снова', async () => {
    const t = tab(ANNA);

    void t.made.failed();
    void t.made.failed();
    expect(t.log).toEqual(['who']);
    await t.answer(me('user', ANNA));
    void t.made.failed();

    expect(t.log).toEqual(['who', 'who']);
  });

  it('вход кончился — дальше ни вопросов, ни attach, ни перезагрузки', async () => {
    const t = tab(ANNA);
    void t.made.failed();
    await t.answer(me('none'));
    const late = end(ANNA);

    void t.made.next(late.made);
    void t.made.failed();

    expect(t.log).toEqual(['who', 'signOut']);
    expect(late.state.closed).toBe(1);
  });

  it('гостевое соединение во вкладке человека: attach не звали, конец закрыт', async () => {
    const t = tab(ANNA);
    const guest = end();

    void t.made.next(guest.made);
    await t.answer(me('guest', 'g-1'));

    expect(t.log).toEqual(['who', 'signOut']);
    expect(guest.state.closed).toBe(1);
  });
});

describe('TabPerson — человек вышел сам', () => {
  it('отметка своего — уход один, и после него поздний конец закрыт', () => {
    const t = tab(ANNA);
    t.marks.add(ANNA);

    t.made.checkLeft();
    t.made.checkLeft();
    const late = end(ANNA);
    void t.made.next(late.made);
    void t.made.failed();

    expect(t.log).toEqual(['leave: вышел сам']);
    expect(late.state.closed).toBe(1);
  });

  it.each([
    ['чужая отметка', ANNA, BORIS],
    ['отметки нет', ANNA, undefined],
    ['гость без отметки', undefined, undefined],
    ['гость при чужой отметке', undefined, ANNA],
  ])('%s — ничего', (_name, person, uuid) => {
    const t = tab(person);
    if (uuid !== undefined) t.marks.add(uuid);

    t.made.checkLeft();

    expect(t.log).toEqual([]);
  });

  it.each([
    ['после неудачной попытки', 'failed'],
    ['на конце без субъекта', 'next'],
  ])('signed-out с отметкой %s — уход', async (_name, way) => {
    const t = tab(ANNA);
    t.marks.add(ANNA);

    if (way === 'failed') void t.made.failed();
    else void t.made.next(end().made);
    await t.answer(me('none'));

    expect(t.log).toEqual(['who', 'leave: вышел сам']);
  });

  it('отметка появилась после «Вход закончился» — всё равно уход', async () => {
    const t = tab(ANNA);
    void t.made.failed();
    await t.answer(me('none'));
    t.marks.add(ANNA);

    t.made.checkLeft();

    expect(t.log).toEqual(['who', 'signOut', 'leave: вышел сам']);
  });

  it('свой выход уводит и без отметки, один раз', () => {
    const t = tab(ANNA);

    t.made.leftHere();
    t.made.leftHere();

    expect(t.log).toEqual(['leave: вышел сам']);
  });

  it.each([
    ['конец с другим субъектом', 'next'],
    ['/_me после неудачной попытки', 'failed'],
  ])(
    'пришёл другой (%s) при отметке своего — он вышел сам',
    async (_name, way) => {
      const t = tab(ANNA);
      t.marks.add(ANNA);

      if (way === 'next') void t.made.next(end(BORIS).made);
      else {
        void t.made.failed();
        await t.answer(me('user', BORIS));
      }

      expect(t.log.at(-1)).toBe('leave: вышел сам');
    },
  );
});

describe('TabPerson — возврат на вкладку после «Вход закончился»', () => {
  const signedOut = async () => {
    const t = tab(ANNA);
    void t.made.failed();
    await t.answer(me('none'));
    t.log.length = 0;
    return t;
  };

  it('вошёл другой — уход, один; ушедшая больше не спрашивает', async () => {
    const t = await signedOut();

    void t.made.returned();
    await t.answer(me('user', BORIS));
    void t.made.returned();

    expect(t.log).toEqual(['who', 'leave']);
  });

  it.each([
    ['тот же человек', me('user', ANNA)],
    ['гость', me('guest', 'g-1')],
    ['никто', me('none')],
    ['не дошло', { kind: 'unreachable' } as const],
    ['5xx', { kind: 'broken' } as const],
  ])(
    '%s — вкладка как есть; на следующем возврате спросит снова',
    async (_name, answer) => {
      const t = await signedOut();

      void t.made.returned();
      await t.answer(answer);
      void t.made.returned();

      expect(t.log).toEqual(['who', 'who']);
    },
  );

  it('один запрос за раз', async () => {
    const t = await signedOut();

    void t.made.returned();
    void t.made.returned();

    expect(t.log).toEqual(['who']);
  });

  it('вход не кончался — возврат ничего не спрашивает', () => {
    const t = tab(ANNA);

    void t.made.returned();

    expect(t.log).toEqual([]);
  });

  it('пока ждали /_me, вкладка ушла по отметке — второго ухода нет', async () => {
    const t = await signedOut();

    void t.made.returned();
    t.marks.add(ANNA);
    t.made.checkLeft();
    await t.answer(me('user', BORIS));

    expect(t.log).toEqual(['who', 'leave: вышел сам']);
  });
});
