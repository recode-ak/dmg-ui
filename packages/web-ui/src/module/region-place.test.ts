import { describe, expect, it } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import type { PageViewState } from '../view/page-view-state.types';
import { type RegionPlace, regionPlace } from './region-place';

const state = (over: Partial<PageViewState> = {}): PageViewState => ({
  status: 'empty',
  refreshing: false,
  issues: [],
  ...over,
});
const refused = (code: string): PageViewState =>
  state({
    status: 'refused',
    view: {
      status: 'refused',
      refusal: { code, text: 'Отказ домена', caught: false },
    } as PageViewState['view'],
  });
const loading = state({ status: 'loading' });
/** Чтение прервано обрывом: ядро отдаёт его дефектом сервера. */
const cut: PageViewState = {
  ...refused(CoreErrors.SERVER_INTERNAL.code),
  stale: 'offline',
};
const noted = state({ note: 'Экран не открылся' });

type About = Parameters<typeof regionPlace>[2];
const about = (over: Partial<About> = {}): About => ({
  link: 'online',
  guest: false,
  left: false,
  ...over,
});

// Строки таблицы «Место области» и их границы.
const ROWS: readonly [
  string,
  'main' | 'side' | 'modal',
  PageViewState,
  About,
  RegionPlace,
][] = [
  ['вид готов', 'main', state({ status: 'ready' }), about(), { kind: 'shown' }],
  [
    'готов, связь пропала',
    'main',
    state({ status: 'ready', stale: 'offline' }),
    about({ link: 'offline' }),
    { kind: 'shown' },
  ],
  ['грузится', 'main', loading, about(), { kind: 'loading' }],
  ['main до первого адреса', 'main', state(), about(), { kind: 'loading' }],
  [
    'грузится без связи',
    'side',
    loading,
    about({ link: 'offline' }),
    { kind: 'waiting' },
  ],
  [
    'main до первого адреса без связи',
    'main',
    state(),
    about({ link: 'offline' }),
    { kind: 'waiting' },
  ],
  [
    'гость и UNAUTHORIZED',
    'main',
    refused(CoreErrors.UNAUTHORIZED.code),
    about({ guest: true }),
    { kind: 'signIn' },
  ],
  [
    'грузится, а вход кончился',
    'main',
    loading,
    about({ link: 'signed-out' }),
    { kind: 'signIn' },
  ],
  [
    'экран не открылся',
    'main',
    { ...noted, failed: true },
    about(),
    { kind: 'failed' },
  ],
  [
    'пусто с заметкой: такой страницы нет',
    'main',
    noted,
    about(),
    { kind: 'absent' },
  ],
  [
    'вошедшему UNAUTHORIZED — отказ текстом',
    'main',
    refused(CoreErrors.UNAUTHORIZED.code),
    about(),
    { kind: 'refused', text: 'Отказ домена' },
  ],
  [
    'гостю другой отказ — его текст',
    'side',
    refused(CoreErrors.ACCESS_DENIED.code),
    about({ guest: true }),
    { kind: 'refused', text: 'Отказ домена' },
  ],
  [
    'чтение прервано, связи нет',
    'main',
    cut,
    about({ link: 'offline' }),
    { kind: 'waiting' },
  ],
  [
    'чтение прервано, вход кончился',
    'main',
    cut,
    about({ link: 'signed-out' }),
    { kind: 'signIn' },
  ],
  [
    'чтение прервано, связь уже есть — идёт перечитывание',
    'side',
    cut,
    about(),
    { kind: 'loading' },
  ],
  [
    'прочий отказ без связи — своим текстом',
    'main',
    { ...refused(CoreErrors.ACCESS_DENIED.code), stale: 'offline' },
    about({ link: 'offline' }),
    { kind: 'refused', text: 'Отказ домена' },
  ],
  [
    'SERVER_INTERNAL при связи — отказ текстом',
    'main',
    refused(CoreErrors.SERVER_INTERNAL.code),
    about(),
    { kind: 'refused', text: 'Отказ домена' },
  ],
  [
    'соседний экран ушёл с заметкой — это не сбой',
    'side',
    noted,
    about({ left: true }),
    { kind: 'closed' },
  ],
  [
    'отказ при заметке исхода — заголовком отказ, заметка под ним',
    'main',
    { ...refused(CoreErrors.ACCESS_DENIED.code), note: 'Задача создана' },
    about(),
    { kind: 'refused', text: 'Отказ домена', note: 'Задача создана' },
  ],
  [
    'заметка повторяет отказ — один раз',
    'main',
    { ...refused(CoreErrors.ACCESS_DENIED.code), note: 'Отказ домена' },
    about(),
    { kind: 'refused', text: 'Отказ домена' },
  ],
  [
    'чтение не ответило — отказ и «Повторить»',
    'main',
    { ...refused(CoreErrors.SERVER_INTERNAL.code), failed: true },
    about(),
    { kind: 'refused', text: 'Отказ домена', retry: true },
  ],
  [
    'чтение прервано обрывом и с failed — ждём связи, а не «не открылось»',
    'main',
    { ...cut, failed: true },
    about({ link: 'offline' }),
    { kind: 'waiting' },
  ],
  ['side пуста без заметки', 'side', state(), about(), { kind: 'closed' }],
  ['modal пуста без заметки', 'modal', state(), about(), { kind: 'closed' }],
];

describe('regionPlace — что стоит на месте области', () => {
  it.each(ROWS)('%s', (_name, region, value, known, place) => {
    expect(regionPlace(region, value, known)).toEqual(place);
  });
});
