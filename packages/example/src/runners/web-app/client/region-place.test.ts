import { describe, expect, it } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import type { PageViewState } from 'dmg-ui/web-ui';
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
const noted = state({ note: 'Экран недоступен' });

type About = Parameters<typeof regionPlace>[2];
const about = (over: Partial<About> = {}): About => ({
  link: 'online',
  guest: false,
  known: false,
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
    'пусто с заметкой, адрес был',
    'main',
    noted,
    about({ known: true }),
    { kind: 'failed' },
  ],
  [
    'пусто с заметкой, адреса не было',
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
  ['side пуста без заметки', 'side', state(), about(), { kind: 'closed' }],
  ['modal пуста без заметки', 'modal', state(), about(), { kind: 'closed' }],
];

describe('regionPlace — что стоит на месте области', () => {
  it.each(ROWS)('%s', (_name, region, value, known, place) => {
    expect(regionPlace(region, value, known)).toEqual(place);
  });
});
