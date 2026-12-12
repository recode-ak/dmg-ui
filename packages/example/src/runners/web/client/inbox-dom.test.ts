import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { PageInboxEntry, ViewSource } from 'dmg-ui/web-ui';
import { NOTE_UNSHOWN } from '../../../frontend/web-kit/view-texts.const';
import { FakeDocument } from '../testing/fake-document';
import type { ExampleGestures } from '../view/example-gestures';
import { CLIENT_TEXTS } from './client-texts.const';
import { InboxDom } from './inbox-dom';

// Блок «Входящие» на поддельном документе: кнопки-ссылки уведомления
// (D-UI-168) — `<a href target rel>` по безопасному адресу, иначе `span` с
// подписью; ссылки на экраны — кнопки «Открыть».

const sourceOf = (
  entries: readonly PageInboxEntry[],
): ViewSource<readonly PageInboxEntry[]> => ({
  get: () => entries,
  subscribe: (listener) => {
    listener(entries);
    return () => {};
  },
});

/** Входящие одной записью; цель — поддельный элемент. */
const shown = (entry: PageInboxEntry) => {
  const target = FakeDocument.element();
  new InboxDom(
    { findNotification: () => undefined },
    {} as ExampleGestures,
  ).show(sourceOf([entry]), target as unknown as HTMLElement);
  return target;
};

beforeEach(() => FakeDocument.install());
afterEach(() => FakeDocument.restore());

describe('InboxDom — кнопки-ссылки уведомления', () => {
  test('безопасный адрес — <a> с target и rel, небезопасный — span; ссылка на экран — «Открыть»', () => {
    const target = shown({
      notification: 'exampleUi/todo/taskAssigned',
      data: {},
      links: [{ screen: 'exampleUi/todo/assignedTasks', params: {} }],
      outlinks: [
        { name: 'help', label: 'Справка', link: 'https://example.org/help' },
        { name: 'bad', label: 'Небезопасная', link: 'javascript:alert(1)' },
      ],
    });
    const item = FakeDocument.descendants(target).find(
      (element) => element.className === 'inbox-item',
    );

    expect(
      item?.children.map((child) => [child.tagName, child.textContent]),
    ).toEqual([
      ['SPAN', NOTE_UNSHOWN],
      ['BUTTON', CLIENT_TEXTS.open],
      ['A', 'Справка'],
      ['SPAN', 'Небезопасная'],
    ]);
    const [, , safe, unsafe] = item?.children ?? [];
    expect(Object.fromEntries(safe?.attributes ?? [])).toEqual({
      href: 'https://example.org/help',
      target: '_blank',
      rel: 'noopener noreferrer',
    });
    expect(unsafe?.attributes.has('href')).toBe(false);
  });

  test('без outlinks — только текст записи', () => {
    const target = shown({
      notification: 'exampleUi/todo/taskAssigned',
      data: {},
      links: [],
    });
    const item = FakeDocument.descendants(target).find(
      (element) => element.className === 'inbox-item',
    );

    expect(item?.children.map((child) => child.tagName)).toEqual(['SPAN']);
  });
});
