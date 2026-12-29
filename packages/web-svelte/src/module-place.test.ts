import { describe, expect, it } from 'bun:test';
import type { SlotState } from 'dmg-ui/web-ui';
import { childHolder, placeNote, returnFocus } from './module-place';
import { MODULE_PLACE_TEXTS } from './module-place.const';

describe('placeNote — что место говорит и даёт ли «Повторить»', () => {
  const note = (state: SlotState) => placeNote(state, MODULE_PLACE_TEXTS);
  const failed = (
    reason: 'unavailable' | 'outdated' | 'crashed' | 'slow',
    link?: 'offline' | 'signed-out',
  ): SlotState => ({
    status: 'failed',
    module: 'todo',
    reason,
    ...(link === undefined ? {} : { link }),
  });

  it('загрузка и отказ — словами фазы «Вид»', () => {
    expect(note({ status: 'loading', module: 'todo' })).toEqual({
      text: 'Загружаем',
    });
    expect(note(failed('crashed'))?.text).toBe(
      'Сейчас недоступно. Попробуй позже',
    );
  });

  it('пустое и показанное место молчит', () => {
    expect(note({ status: 'empty' })).toBeUndefined();
    expect(note({ status: 'shown', module: 'todo' })).toBeUndefined();
  });

  it('без связи и после конца входа — разные слова, кнопки нет', () => {
    const waiting = (link: 'offline' | 'signed-out') =>
      note({ status: 'waiting', module: 'todo', link });

    expect(waiting('offline')).toEqual({
      text: 'Нет связи. Откроется, когда она появится',
    });
    expect(waiting('signed-out')).toEqual({ text: 'Войди, чтобы открыть' });
  });

  it('долгая загрузка названа, «Повторить» доступен и без связи', () => {
    expect(note(failed('slow', 'offline'))).toEqual({
      text: 'Загружаем дольше обычного',
      retry: { disabled: false },
    });
  });

  it('«Повторить», ведущее к перезагрузке, без связи недоступно', () => {
    for (const reason of ['unavailable', 'outdated'] as const) {
      expect(note(failed(reason))?.retry).toEqual({ disabled: false });
      expect(note(failed(reason, 'offline'))?.retry).toEqual({
        disabled: true,
      });
      expect(note(failed(reason, 'signed-out'))?.retry).toEqual({
        disabled: true,
      });
    }
    expect(note(failed('crashed', 'offline'))?.retry).toEqual({
      disabled: false,
    });
  });
});

describe('childHolder — узел модуля внутри места', () => {
  it('open добавляет новый узел в место, close снимает только его', () => {
    const children: { remove(): void }[] = [];
    const holder = childHolder(
      { append: (node) => void children.push(node) },
      () => {
        const node = {
          remove: () => void children.splice(children.indexOf(node), 1),
        };
        return node;
      },
    );

    const first = holder.open();
    const second = holder.open();
    holder.close(first);

    expect(first).not.toBe(second);
    expect(children).toEqual([second]);
  });
});

describe('returnFocus — фокус после «Повторить»', () => {
  const button = {};
  /** Страница: фокус на `active`, цели появляются на кадре `drawnAt`. */
  const after = async (
    active: 'body' | 'nothing' | 'button' | 'elsewhere',
    { drawnAt = 1, goneAt = Number.POSITIVE_INFINITY, hidden = 0 } = {},
  ) => {
    const calls: string[] = [];
    const body = {};
    const page = {
      body,
      activeElement: { body, nothing: null, button, elsewhere: {} }[
        active
      ] as unknown,
    };
    let frames = 0;
    const targets = Array.from({ length: hidden + 1 }, (_, at) => {
      const target = {
        focus: () => {
          calls.push(`focus ${at}`);
          // Скрытое место фокуса не берёт.
          if (at >= hidden) page.activeElement = target;
        },
      };
      return target;
    });
    await returnFocus(
      page,
      button,
      () => {
        if (frames >= goneAt) return undefined;
        return frames >= drawnAt ? targets : [];
      },
      async () => {
        frames += 1;
      },
    );
    return { calls, frames };
  };

  it('остался на исчезнувшей кнопке или на ней самой — на цель', async () => {
    for (const active of ['body', 'nothing', 'button'] as const) {
      expect((await after(active)).calls).toEqual(['focus 0']);
    }
  });

  it('человек ушёл в другое место — фокус не трогают', async () => {
    expect((await after('elsewhere')).calls).toEqual([]);
  });

  it('заголовок рисуется не сразу — его ждут; скрытый пропускают', async () => {
    expect(await after('body', { drawnAt: 3, hidden: 1 })).toEqual({
      calls: ['focus 0', 'focus 1'],
      frames: 3,
    });
  });

  it('место показало другое — ждать перестают', async () => {
    const { calls, frames } = await after('body', { drawnAt: 9, goneAt: 2 });
    expect([calls, frames]).toEqual([[], 2]);
  });

  it('цели так и нет — ждать перестают', async () => {
    const never = { drawnAt: Number.POSITIVE_INFINITY };
    const { calls, frames } = await after('body', never);
    expect([calls, frames]).toEqual([[], 300]);
  });
});
