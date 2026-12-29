import { describe, expect, it } from 'bun:test';
import type { SlotState } from 'dmg-ui/web-ui';
import { childHolder, placeNote, retryModule } from './module-place';
import { MODULE_PLACE_TEXTS } from './module-place.const';

describe('retryModule — «Повторить» отказавшего места', () => {
  const press = (reason: 'unavailable' | 'outdated' | 'crashed' | 'slow') => {
    const calls: string[] = [];
    retryModule(reason, { retry: () => calls.push('retry') }, () =>
      calls.push('reload'),
    );
    return calls;
  };

  it('упавший модуль показывается заново', () => {
    expect(press('crashed')).toEqual(['retry']);
  });

  it('едущий долго ждём дальше, без перезагрузки', () => {
    expect(press('slow')).toEqual(['retry']);
  });

  it('не приехавший и устаревший — перезагрузка страницы', () => {
    expect(press('unavailable')).toEqual(['reload']);
    expect(press('outdated')).toEqual(['reload']);
  });
});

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
