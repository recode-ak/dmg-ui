import { afterEach, describe, expect, test } from 'bun:test';
import { h } from './dom-element';

// Единственное место сборки элементов страницы: адрес ссылки проверяется
// `ExternalUrl` повторно, хотя модель ссылки (`LinkModels`) уже отбросила
// небезопасный адрес. Документ подменён минимальным: `h` нужны
// `createElement`, `setAttribute`, `append` и `addEventListener`.

type FakeElement = {
  className: string;
  textContent: string;
  readonly attributes: Map<string, string>;
  setAttribute(name: string, value: string): void;
  append(): void;
  addEventListener(): void;
};

const fakeElement = (): FakeElement => {
  const attributes = new Map<string, string>();
  return {
    className: '',
    textContent: '',
    attributes,
    setAttribute(name: string, value: string) {
      attributes.set(name, value);
    },
    append() {},
    addEventListener() {},
  };
};

const installDocument = (): FakeElement => {
  const element = fakeElement();
  (globalThis as { document?: unknown }).document = {
    createElement: () => element,
  };
  return element;
};

afterEach(() => {
  (globalThis as { document?: unknown }).document = undefined;
});

describe('h — адрес ссылки', () => {
  test('безопасный адрес ставится с rel и target', () => {
    const created = installDocument();

    h('a', { link: { label: 'Профиль', href: 'https://example.org/users/1' } });

    expect(created.attributes.get('href')).toBe('https://example.org/users/1');
    expect(created.attributes.get('rel')).toBe('noopener noreferrer');
    expect(created.attributes.get('target')).toBe('_blank');
  });

  test('небезопасный адрес в модели — без href, rel и target', () => {
    const created = installDocument();

    h('a', { link: { label: 'Профиль', href: 'javascript:alert(1)' } });

    expect(created.attributes.has('href')).toBe(false);
    expect(created.attributes.has('rel')).toBe(false);
    expect(created.attributes.has('target')).toBe(false);
  });

  test('модель без адреса — без href', () => {
    const created = installDocument();

    h('a', { link: { label: 'Профиль' } });

    expect(created.attributes.has('href')).toBe(false);
  });
});
