import { describe, expect, test } from 'bun:test';
import type {
  Message,
  MessageLink,
  MessageOption,
} from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import { MessageFit } from './message-fit';
import type { MessengerCapabilities } from './messenger.types';

// Кнопки-ссылки в подгонке (D-UI-142): ссылки и варианты делят `options.max`,
// ссылки сохраняются первыми, лишние варианты режутся с хвоста. Подпись
// ссылки — по `options.label`, адрес — по `links.url` в байтах UTF-8, длиннее —
// ссылка отброшена. Разрез ссылки — `limit: 'link'`. Безопасность адреса
// `MessageFit` не проверяет: это край мессенджера.

const CAPABILITIES: MessengerCapabilities = {
  name: 'проба',
  kinds: ['text'],
  edit: true,
  text: { max: 4096, unit: 'codePoint' },
  textWithOptions: { max: 1024, unit: 'codePoint' },
  options: { max: 3, label: { max: 20, unit: 'grapheme' }, ref: 8 },
  form: false,
  initiative: { kind: 'always' },
  community: { signals: [], operations: [] },
  links: { url: 40 },
};

const fit = () => new MessageFit(CAPABILITIES);

const option = (n: number, label = `Вариант ${n}`): MessageOption => ({
  ref: `r${n}`,
  label,
});

const link = (
  label = 'Войти в группу',
  url = 'https://example.org/join',
): MessageLink => ({ label, url });

const message = (
  text: string,
  options: readonly MessageOption[],
  links: readonly MessageLink[],
): Message => ({ kind: 'text', text: TextBuilder.of(text), options, links });

describe('MessageFit — ссылки в лимитах', () => {
  test('уложилось — тот же объект и разрезов нет', () => {
    const fitting = message('Войди', [option(1), option(2)], [link()]);

    const fitted = fit().message(fitting);

    expect(fitted.value).toBe(fitting);
    expect(fitted.cuts).toEqual([]);
  });

  test('ровно на пределах (ссылки и варианты вместе — три, адрес — 40 байт, подпись — 20) — тот же объект', () => {
    const url = `https://example.org/${'a'.repeat(20)}`;
    const edge = message(
      'Войди',
      [option(1), option(2)],
      [{ label: 'ш'.repeat(20), url }],
    );

    expect(new TextEncoder().encode(url)).toHaveLength(40);
    expect(fit().message(edge).value).toBe(edge);
    expect(fit().message(edge).cuts).toEqual([]);
  });

  test('сообщение без ссылок — результат без ключа links', () => {
    const plain: Message = {
      kind: 'text',
      text: TextBuilder.of('a'.repeat(1100)),
      options: [option(1)],
    };

    const fitted = fit().message(plain);

    expect(fitted.cuts).toHaveLength(1);
    expect(fitted.value).not.toHaveProperty('links');
  });

  test('безопасность адреса MessageFit не проверяет: небезопасный адрес в пределах длины — как есть', () => {
    const odd = message('Войди', [], [link('Нажми', 'javascript:alert(1)')]);

    const fitted = fit().message(odd);

    expect(fitted.value).toBe(odd);
    expect(fitted.cuts).toEqual([]);
  });
});

describe('MessageFit — адрес ссылки', () => {
  test('адрес на байт длиннее предела — ссылка отброшена, разрез link с длиной в байтах', () => {
    const url = `https://example.org/${'a'.repeat(21)}`;
    const source = message('Войди', [option(1)], [link('Нажми', url)]);
    const before = structuredClone(source);

    const fitted = fit().message(source);

    expect(fitted.value).toStrictEqual({
      kind: 'text',
      text: TextBuilder.of('Войди'),
      options: [option(1)],
    });
    expect(fitted.cuts).toStrictEqual([
      { limit: 'link', max: 40, unit: 'utf8', length: 41, index: 0 },
    ]);
    expect(source).toEqual(before);
  });

  test('длина адреса — в байтах UTF-8, а не в знаках: 31 знак кириллицей дают 42 байта', () => {
    const url = `https://example.org/${'я'.repeat(11)}`;

    const fitted = fit().message(message('Войди', [], [link('Нажми', url)]));

    expect(url).toHaveLength(31);
    expect(fitted.value).not.toHaveProperty('links');
    expect(fitted.cuts).toStrictEqual([
      { limit: 'link', max: 40, unit: 'utf8', length: 42, index: 0 },
    ]);
  });

  test('длинный адрес первой ссылки — отброшена только она, вторая остаётся на месте', () => {
    const long = link('Длинная', `https://example.org/${'a'.repeat(40)}`);
    const short = link('Короткая', 'https://example.org/ok');

    const fitted = fit().message(message('Войди', [], [long, short]));

    expect(fitted.value).toStrictEqual({
      kind: 'text',
      text: TextBuilder.of('Войди'),
      options: [],
      links: [short],
    });
    expect(fitted.cuts).toStrictEqual([
      { limit: 'link', max: 40, unit: 'utf8', length: 60, index: 0 },
    ]);
  });

  test('адрес в разрезе не называется: в нём только предел, единица, длина и номер', () => {
    const secret = `https://example.org/secret-${'z'.repeat(40)}`;

    const fitted = fit().message(message('Войди', [], [link('Нажми', secret)]));

    expect(JSON.stringify(fitted.cuts)).not.toContain('secret');
    expect(JSON.stringify(fitted.cuts)).not.toContain('example.org');
  });
});

describe('MessageFit — подпись ссылки', () => {
  test('подпись длиннее options.label — обрезана с «…», разрез link с номером ссылки', () => {
    const source = message(
      'Войди',
      [],
      [link('Первая'), link('д'.repeat(21), 'https://example.org/b')],
    );

    const fitted = fit().message(source);

    expect(fitted.value).toStrictEqual({
      kind: 'text',
      text: TextBuilder.of('Войди'),
      options: [],
      links: [
        link('Первая'),
        link(`${'д'.repeat(19)}…`, 'https://example.org/b'),
      ],
    });
    expect(fitted.cuts).toStrictEqual([
      { limit: 'link', max: 20, unit: 'grapheme', length: 21, index: 1 },
    ]);
  });

  test('номер разреза подписи — по исходному списку: первая ссылка отброшена по адресу, подпись второй обрезана', () => {
    const dropped = link('Длинная', `https://example.org/${'a'.repeat(40)}`);
    const source = message(
      'Войди',
      [],
      [dropped, link('д'.repeat(21), 'https://example.org/b')],
    );

    const fitted = fit().message(source);

    expect(fitted.value).toStrictEqual({
      kind: 'text',
      text: TextBuilder.of('Войди'),
      options: [],
      links: [link(`${'д'.repeat(19)}…`, 'https://example.org/b')],
    });
    expect(fitted.cuts).toStrictEqual([
      { limit: 'link', max: 40, unit: 'utf8', length: 60, index: 0 },
      { limit: 'link', max: 20, unit: 'grapheme', length: 21, index: 1 },
    ]);
  });

  test('обрезка подписи не меняет адрес ссылки', () => {
    const url = 'https://example.org/keep';

    const fitted = fit().message(
      message('Войди', [], [link('д'.repeat(30), url)]),
    );

    expect(fitted.value.links?.[0]?.url).toBe(url);
  });
});

describe('MessageFit — ссылки и число вариантов', () => {
  test('ссылка и три варианта — вместе четыре, лимит три: хвост вариантов отброшен, ссылка на месте', () => {
    const source = message(
      'Выбери',
      [option(1), option(2), option(3)],
      [link()],
    );

    const fitted = fit().message(source);

    expect(fitted.value).toStrictEqual({
      kind: 'text',
      text: TextBuilder.of('Выбери'),
      options: [option(1), option(2)],
      links: [link()],
    });
    expect(fitted.cuts).toStrictEqual([
      { limit: 'options', max: 3, length: 4 },
    ]);
  });

  test('две ссылки и пять вариантов — остаётся один вариант (первый)', () => {
    const second = link('Вторая', 'https://example.org/second');
    const source = message(
      'Выбери',
      [1, 2, 3, 4, 5].map((n) => option(n)),
      [link(), second],
    );

    const fitted = fit().message(source);

    expect(fitted.value.options).toEqual([option(1)]);
    expect(fitted.value.links).toEqual([link(), second]);
    expect(fitted.cuts).toStrictEqual([
      { limit: 'options', max: 3, length: 7 },
    ]);
  });

  test('ссылки заняли весь лимит — вариантов не остаётся, все ссылки сохранены', () => {
    const links = [1, 2, 3].map((n) =>
      link(`Ссылка ${n}`, `https://example.org/${n}`),
    );

    const fitted = fit().message(message('Выбери', [option(1)], links));

    expect(fitted.value.options).toEqual([]);
    expect(fitted.value.links).toEqual(links);
    expect(fitted.cuts).toStrictEqual([
      { limit: 'options', max: 3, length: 4 },
    ]);
  });

  test('отброшенная по длине ссылка место не занимает: оставленная ссылка и два варианта — ровно три, вариантов не режется', () => {
    const dropped = link('Длинная', `https://example.org/${'a'.repeat(40)}`);
    const kept = link();

    const fitted = fit().message(
      message('Выбери', [option(1), option(2)], [dropped, kept]),
    );

    expect(fitted.value.options).toEqual([option(1), option(2)]);
    expect(fitted.cuts.map((cut) => cut.limit)).toEqual(['link']);
  });
});

describe('MessageFit — ссылок больше options.max', () => {
  test('четыре ссылки при лимите три — хвост отброшен, разрез options с числом ссылок', () => {
    const links = [1, 2, 3, 4].map((n) =>
      link(`Ссылка ${n}`, `https://example.org/${n}`),
    );

    const fitted = fit().message(message('Выбери', [], links));

    expect(fitted.value.links).toEqual(links.slice(0, 3));
    expect(fitted.value.options).toEqual([]);
    expect(fitted.cuts).toStrictEqual([
      { limit: 'options', max: 3, length: 4 },
    ]);
  });

  test('ссылок больше лимита и варианты — ссылки заняли лимит, вариантов нет, разрез options один: ссылки и варианты вместе', () => {
    const links = [
      link('д'.repeat(25), 'https://example.org/first'),
      link('Первая', 'https://example.org/second'),
      link('Вторая', 'https://example.org/third'),
      link('Третья', 'https://example.org/fourth'),
    ];

    const fitted = fit().message(
      message('Выбери', [option(1), option(2)], links),
    );

    expect(fitted.value.links).toEqual([
      link(`${'д'.repeat(19)}…`, 'https://example.org/first'),
      ...links.slice(1, 3),
    ]);
    expect(fitted.value.options).toEqual([]);
    expect(fitted.cuts).toStrictEqual([
      { limit: 'options', max: 3, length: 6 },
      { limit: 'link', max: 20, unit: 'grapheme', length: 25, index: 0 },
    ]);
  });

  test('хвост ссылок сверх лимита отрезан до подгонки подписи: подпись отброшенной ссылки разреза не даёт', () => {
    const links = [
      link('Первая', 'https://example.org/1'),
      link('Вторая', 'https://example.org/2'),
      link('Третья', 'https://example.org/3'),
      link('д'.repeat(25), 'https://example.org/4'),
    ];

    const fitted = fit().message(message('Выбери', [], links));

    expect(fitted.value.links).toEqual(links.slice(0, 3));
    expect(fitted.cuts).toStrictEqual([
      { limit: 'options', max: 3, length: 4 },
    ]);
  });

  test('без возможности ссылок хвост вариантов режется, а ссылки остаются текстом целиком', () => {
    const links = [1, 2].map((n) =>
      link(`Ссылка ${n}`, `https://example.org/${n}`),
    );
    const withoutLinks: MessengerCapabilities = {
      name: 'проба',
      kinds: ['text'],
      edit: true,
      text: { max: 4096, unit: 'codePoint' },
      textWithOptions: { max: 1024, unit: 'codePoint' },
      options: { max: 3, label: { max: 20, unit: 'grapheme' }, ref: 8 },
      form: false,
      initiative: { kind: 'always' },
      community: { signals: [], operations: [] },
    };

    const fitted = new MessageFit(withoutLinks).message(
      message(
        'Выбери',
        [1, 2, 3, 4].map((n) => option(n)),
        links,
      ),
    );

    expect(fitted.value.links).toEqual(links);
    expect(fitted.value.options).toHaveLength(3);
    expect(fitted.cuts).toStrictEqual([
      { limit: 'options', max: 3, length: 4 },
    ]);
  });

  test('без возможности ссылок кнопок-ссылок нет: лимит вариантов они не занимают', () => {
    const withoutLinks: MessengerCapabilities = {
      name: 'проба',
      kinds: ['text'],
      edit: true,
      text: { max: 4096, unit: 'codePoint' },
      textWithOptions: { max: 1024, unit: 'codePoint' },
      options: { max: 3, label: { max: 20, unit: 'grapheme' }, ref: 8 },
      form: false,
      initiative: { kind: 'always' },
      community: { signals: [], operations: [] },
    };
    const links = [1, 2, 3, 4].map((n) =>
      link(`Ссылка ${n}`, `https://example.org/${n}`),
    );

    const fitted = new MessageFit(withoutLinks).message(
      message('Выбери', [option(1), option(2), option(3)], links),
    );

    expect(fitted.value.links).toEqual(links);
    expect(fitted.value.options).toHaveLength(3);
    expect(fitted.cuts).toEqual([]);
  });
});

describe('MessageFit — текст сообщения со ссылкой', () => {
  test('ссылка без вариантов — всё равно кнопка: текст по textWithOptions, а не по text', () => {
    const long = message('a'.repeat(2000), [], [link()]);
    const same: Message = {
      kind: 'text',
      text: TextBuilder.of('a'.repeat(2000)),
      options: [],
    };

    const fitted = fit().message(long);

    expect(fitted.cuts).toStrictEqual([
      { limit: 'textWithOptions', max: 1024, unit: 'codePoint', length: 2000 },
    ]);
    expect(fitted.value.links).toEqual([link()]);
    expect(fit().message(same).cuts).toEqual([]);
  });
});

describe('MessageFit — порядок разрезов со ссылками', () => {
  test('адрес ссылки, число ссылок и вариантов, подпись ссылки, подпись варианта, текст', () => {
    const source = message(
      'a'.repeat(1100),
      [option(1), option(2, 'д'.repeat(25)), option(3)],
      [
        link('д'.repeat(25), 'https://example.org/ok'),
        link('Длинная', `https://example.org/${'b'.repeat(40)}`),
      ],
    );

    const fitted = fit().message(source);

    expect(fitted.cuts).toStrictEqual([
      { limit: 'link', max: 40, unit: 'utf8', length: 60, index: 1 },
      { limit: 'options', max: 3, length: 4 },
      { limit: 'link', max: 20, unit: 'grapheme', length: 25, index: 0 },
      { limit: 'label', max: 20, unit: 'grapheme', length: 25, index: 1 },
      { limit: 'textWithOptions', max: 1024, unit: 'codePoint', length: 1100 },
    ]);
  });
});
