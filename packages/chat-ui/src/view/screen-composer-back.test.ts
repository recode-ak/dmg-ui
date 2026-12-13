import { describe, expect, test } from 'bun:test';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type InstanceView,
  ScreenDef,
  UiIds,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { AppChatViews } from './app-chat-views';
import { ChatViews } from './chat-views';
import { ScreenComposer } from './screen-composer';
import { ScreenPresenter } from './screen-presenter';
import type { ViewOption } from './view.types';

// Действие вместо «Назад» (`back: true`) в показе: доступно — автокнопки
// «Назад» нет, вариант действия на своём месте; отключено — «🚫 подпись» и
// «Назад» при непустом пути; скрыто (нет в виде) — «Назад» как прежде; вид в
// отказе — «Повторить», «Назад», «В начало», как прежде.

const CardScreenDef = ScreenDef.define({
  name: 'card',
  label: 'Карточка',
  description: 'Карточка с возвратом к списку.',
  reads: [],
  data: v.object({ title: v.pipe(v.string(), v.description('Название')) }),
  actions: {
    finish: { label: 'Закончить', description: 'Доступно.' },
    toList: {
      label: 'К списку',
      description: 'Вместо «Назад».',
      back: true,
    },
    rename: { label: 'Переименовать', description: 'Доступно.' },
  },
});

const DeskUiModuleDef = UiModuleDef.define({
  name: 'desk',
  label: 'Стол',
  description: 'Экран карточки.',
  screens: [CardScreenDef],
  stories: [],
});

const BackSetDef = UiSetDef.define({
  name: 'backUi',
  label: 'Набор показа',
  description: 'Один экран для сборщика показа.',
  app: ExampleAppDef,
  modules: [DeskUiModuleDef],
});

const CARD = new UiIds(BackSetDef).screen(CardScreenDef);
const AVAILABLE = { kind: 'available' } as const;
const DISABLED = { kind: 'disabled', text: 'Пока нельзя' } as const;

const FINISH: ViewOption = {
  kind: 'action',
  name: 'finish',
  label: 'Закончить',
};
const TO_LIST: ViewOption = {
  kind: 'action',
  name: 'toList',
  label: 'К списку',
};
const RENAME: ViewOption = {
  kind: 'action',
  name: 'rename',
  label: 'Переименовать',
};
const BACK: ViewOption = { kind: 'back', label: 'Назад' };

const viewOf = (actions: InstanceView['actions']): InstanceView => ({
  screen: CARD,
  address: { screen: CARD, params: {} },
  revision: 1,
  status: 'ready',
  data: { title: 'Хлеб' },
  context: testRenderContext,
  actions,
  locals: [],
});

const composer = new ScreenComposer(
  AppChatViews.ofSet(BackSetDef, [
    ChatViews.of(DeskUiModuleDef, [
      ScreenPresenter.for(
        CardScreenDef,
        ({ data }) => `Карточка: ${data?.title}`,
      ),
    ]),
  ]),
  MemoryMessenger.editing().capabilities,
);

const optionsOf = (view: InstanceView, back: boolean) =>
  composer.compose(view, back).messages.at(-1)?.options;

describe('ScreenComposer — действие вместо «Назад»', () => {
  test('путь не пуст, действие доступно — «Назад» нет, вариант действия на своём месте', () => {
    const view = viewOf([
      { name: 'finish', availability: AVAILABLE, fields: [] },
      { name: 'toList', availability: AVAILABLE, fields: [] },
      { name: 'rename', availability: AVAILABLE, fields: [] },
    ]);

    expect(optionsOf(view, true)).toEqual([FINISH, TO_LIST, RENAME]);
  });

  test('действие отключено — «🚫 подпись» и «Назад» при непустом пути', () => {
    const view = viewOf([
      { name: 'finish', availability: AVAILABLE, fields: [] },
      { name: 'toList', availability: DISABLED, fields: [] },
    ]);

    expect(optionsOf(view, true)).toEqual([
      FINISH,
      { kind: 'disabled', name: 'toList', label: '🚫 К списку' },
      BACK,
    ]);
  });

  test('действие скрыто (нет в виде) — «Назад» при непустом пути', () => {
    const view = viewOf([
      { name: 'finish', availability: AVAILABLE, fields: [] },
    ]);

    expect(optionsOf(view, true)).toEqual([FINISH, BACK]);
  });

  test('вид в отказе — «Повторить», «Назад», «В начало», как прежде', () => {
    const view: InstanceView = {
      ...viewOf([]),
      status: 'refused',
      data: undefined,
      refusal: { code: 'NOT_FOUND', text: 'Нет такой карточки', caught: false },
    };

    expect(optionsOf(view, true)).toEqual([
      { kind: 'retry', label: 'Повторить' },
      BACK,
      { kind: 'home', label: 'В начало' },
    ]);
  });
});
