import { describe, expect, it } from 'bun:test';
import { guardPresses } from './press-guard';

// Окно и узлы — подставные: DOM в тестах нет. Настоящий двойной щелчок —
// в `browser/example-web-app-look.browser.test.ts`.

/** Узел с тем, что читает сторож: тег, тип и `closest` по «тег[type="x"]». */
type Fake = {
  readonly tagName: string;
  readonly type?: string;
  closest(selector: string): Fake | null;
};

const node = (tag: string, type?: string, parent?: Fake): Fake => ({
  tagName: tag.toUpperCase(),
  ...(type === undefined ? {} : { type }),
  closest(selector) {
    const matches = selector.split(',').some((part) => {
      const [, name, wanted] =
        /^\s*([a-z]+)(?:\[type="([a-z]+)"\])?\s*$/.exec(part) ?? [];
      return name === tag && (wanted === undefined || wanted === type);
    });
    return matches ? this : (parent?.closest(selector) ?? null);
  },
});

/** Страница: слушатели захвата окна раньше обработчика модуля и отправки. */
const page = () => {
  const listeners = new Map<string, (event: unknown) => void>();
  guardPresses({
    addEventListener: (
      type: string,
      listener: (event: unknown) => void,
      capture?: unknown,
    ) => {
      expect(capture).toBe(true);
      listeners.set(type, listener);
    },
  } as unknown as Window);

  return (type: 'click' | 'keydown', target: Fake, facts: object) => {
    const event = {
      target,
      ...facts,
      prevented: false,
      stopped: false,
      preventDefault() {
        this.prevented = true;
      },
      stopImmediatePropagation() {
        this.stopped = true;
      },
    };
    listeners.get(type)?.(event);
    return event;
  };
};

const button = node('button', 'submit');
const inside = node('span', undefined, button);

describe('guardPresses — лишние нажатия до обработчиков модулей', () => {
  it.each([
    ['по надписи внутри кнопки', inside],
    ['по самой кнопке', button],
    ['по input отправки', node('input', 'submit')],
  ])('второй щелчок %s гасится: ни обработчика, ни отправки', (_, target) => {
    const dispatch = page();

    const first = dispatch('click', target, { detail: 1 });
    const second = dispatch('click', target, { detail: 2 });

    expect([first.prevented, first.stopped]).toEqual([false, false]);
    expect([second.prevented, second.stopped]).toEqual([true, true]);
  });

  it('щелчок по ссылке и по отметке с detail 2 проходит', () => {
    const dispatch = page();

    for (const target of [
      node('a'),
      node('span', undefined, node('a')),
      node('input', 'checkbox'),
    ]) {
      expect(dispatch('click', target, { detail: 2 }).prevented).toBe(false);
    }
  });

  it.each([
    ['button', node('button', 'button')],
    ['поле строки', node('input', 'text')],
    ['input без типа', node('input')],
  ])('повтор Enter на %s гасится, первый — нет', (_, target) => {
    const dispatch = page();

    const first = dispatch('keydown', target, { key: 'Enter', repeat: false });
    const held = dispatch('keydown', target, { key: 'Enter', repeat: true });

    expect([first.prevented, held.prevented]).toEqual([false, true]);
  });

  it.each([
    ['textarea', node('textarea')],
    ['select', node('select')],
    ['summary', node('summary')],
    ['ссылка', node('a')],
    ['отметка', node('input', 'checkbox')],
    ['переключатель', node('input', 'radio')],
  ])('повтор Enter на %s не трогается', (_, target) => {
    const dispatch = page();

    const held = dispatch('keydown', target, { key: 'Enter', repeat: true });

    expect(held.prevented).toBe(false);
  });
});
