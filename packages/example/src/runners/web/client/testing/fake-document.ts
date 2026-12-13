// Минимальный документ для модульных тестов сборки DOM клиента (`h`,
// `BodyDom`, `InboxDom`) без браузера: элемент помнит тег, класс, текст,
// атрибуты, детей и обработчики. `instanceof HTMLInputElement` и прочие
// классы DOM здесь не определены — тест не должен строить элементы со
// значением (`value`) или отметкой (`checked`).

/** Элемент поддельного документа. */
export type FakeElement = {
  readonly tagName: string;
  className: string;
  textContent: string;
  readonly attributes: Map<string, string>;
  readonly children: FakeElement[];
  readonly listeners: Map<string, () => void>;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  append(child: FakeElement): void;
  replaceChildren(...children: FakeElement[]): void;
  addEventListener(type: string, listener: () => void): void;
};

const fakeElement = (tag: string): FakeElement => {
  const element: FakeElement = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    attributes: new Map(),
    children: [],
    listeners: new Map(),
    setAttribute(name, value) {
      element.attributes.set(name, value);
    },
    removeAttribute(name) {
      element.attributes.delete(name);
    },
    append(child) {
      element.children.push(child);
    },
    replaceChildren(...children) {
      element.children.splice(0, element.children.length, ...children);
    },
    addEventListener(type, listener) {
      element.listeners.set(type, listener);
    },
  };
  return element;
};

/**
 * Подменённый `globalThis.document`: `install` ставит документ, `restore`
 * убирает (в `afterEach`). `element` — отдельный элемент, например цель
 * `replaceChildren`.
 */
export const FakeDocument = {
  install(): void {
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => fakeElement(tag),
    };
  },

  restore(): void {
    (globalThis as { document?: unknown }).document = undefined;
  },

  element(tag = 'div'): FakeElement {
    return fakeElement(tag);
  },

  /** Элемент DOM как поддельный: тест сам построил его в поддельном документе. */
  of(element: unknown): FakeElement {
    return element as FakeElement;
  },

  /** Все потомки элемента (глубина — первым), без него самого. */
  descendants(element: FakeElement): FakeElement[] {
    return element.children.flatMap((child) => [
      child,
      ...FakeDocument.descendants(child),
    ]);
  },
} as const;
