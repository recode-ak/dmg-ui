import type { GraphKinds } from 'dmg-core/graph';
import manifestFile from '../../../../package.json' with { type: 'json' };
import { UI_PROPS } from './ui-props';

/** Имя поставщика графа ядра UI. */
export const UI_PROVIDER = 'dmg-ui';

/**
 * Версия поставщиков графа пакета — `version` из корневого `package.json`;
 * её же берут поставщики каналов.
 */
export const UI_VERSION: string = manifestFile.version;

/** Префикс правил графа ядра UI: у каждого пакета канала свой. */
export const UI_RULE_PREFIX = 'UI';

// Литеральные типы нужны пакетам каналов: `as const` оставляет значения
// строками-литералами, а не `string`.

/** Имена видов узлов; совпадают с `dmg` Def, у действий Def нет. */
export const UI_NODE_KINDS = {
  set: 'uiSet',
  module: 'uiModule',
  story: 'story',
  screen: 'screen',
  action: 'action',
  notification: 'notification',
  notificationAction: 'notificationAction',
  socket: 'socket',
  plug: 'plug',
  variant: 'variant',
  app: 'uiApp',
} as const;

/** Имена видов рёбер; `invokes`, `notifiedBy`, `reads` вправе ставить пакеты каналов. */
export const UI_EDGE_KINDS = {
  includes: 'includes',
  entry: 'entry',
  reads: 'reads',
  recipients: 'recipients',
  invokes: 'invokes',
  leadsTo: 'leadsTo',
  refreshedBy: 'refreshedBy',
  notifiedBy: 'notifiedBy',
  links: 'links',
  catches: 'catches',
  leads: 'leads',
  requires: 'requires',
  omits: 'omits',
  redirects: 'redirects',
  hosts: 'hosts',
  plugs: 'plugs',
} as const;

/** Виды узлов и рёбер ядра UI и схемы их свойств; данные, как `DOMAIN_KINDS`. */
export const UI_KINDS: GraphKinds = {
  nodes: [
    {
      kind: UI_NODE_KINDS.set,
      label: 'Набор UI',
      description: 'Набор UI-модулей одного доменного приложения.',
      props: UI_PROPS.uiSet,
    },
    {
      kind: UI_NODE_KINDS.module,
      label: 'UI-модуль',
      description:
        'UI-модуль набора: экраны, сторис и уведомления; раздел или вспомогательный (`section`).',
      props: UI_PROPS.uiModule,
    },
    {
      kind: UI_NODE_KINDS.story,
      label: 'Сторис',
      description:
        'Путь пользователя по экранам модуля к исходам; входы — свойство `startsFrom`.',
      props: UI_PROPS.story,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.screen,
      label: 'Экран',
      description:
        'Экран: параметры адреса, состояние, данные, выходы и примеры.',
      props: UI_PROPS.screen,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.action,
      label: 'Действие экрана',
      description: 'Действие экрана: вызов command UC или переход.',
      props: UI_PROPS.action,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.notification,
      label: 'Уведомление',
      description: 'Уведомление человеку по доменному событию.',
      props: UI_PROPS.notification,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.notificationAction,
      label: 'Действие уведомления',
      description:
        'Действие уведомления: вызов command UC от имени получателя; вход — из payload события.',
      props: UI_PROPS.notificationAction,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.socket,
      label: 'Место',
      description:
        'Место сервиса для вклада другого модуля: договор — что даёт вкладу (`given`), что берёт (`take`), какие тексты и варианты ждёт.',
      props: UI_PROPS.socket,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.plug,
      label: 'Вклад',
      description:
        'Вклад потребителя в место сервиса: ключ в месте, тексты с подстановками из `data`; варианты — узлы под вкладом.',
      props: UI_PROPS.plug,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.variant,
      label: 'Вариант вклада',
      description:
        'Вариант вклада: исполняется как действие экрана места; вид, «что будет» и заметки исхода с подстановками из `data` вклада.',
      props: UI_PROPS.variant,
      partOfParent: true,
    },
    {
      kind: UI_NODE_KINDS.app,
      label: 'Приложение UI',
      description: 'Набор UI в одном канале: сторис, уведомления и входы.',
      props: UI_PROPS.uiApp,
    },
  ],
  edges: [
    {
      kind: UI_EDGE_KINDS.includes,
      label: 'Включает',
      description:
        'Приложение UI включает сторис и уведомление, сторис включает экран.',
      impact: 'depends',
    },
    {
      kind: UI_EDGE_KINDS.entry,
      label: 'Вход',
      description: 'Приложение UI начинает работу с экрана.',
    },
    {
      kind: UI_EDGE_KINDS.reads,
      label: 'Читает UC',
      description:
        'Экран, уведомление или вклад (загрузка своих данных) читает данные query UC.',
      impact: 'calls',
    },
    {
      kind: UI_EDGE_KINDS.recipients,
      label: 'Получатели из UC',
      description:
        'Уведомление берёт получателей из выхода query UC, вызванного системой.',
      impact: 'calls',
    },
    {
      kind: UI_EDGE_KINDS.invokes,
      label: 'Вызывает UC',
      description:
        'Действие экрана, вариант вклада, действие уведомления (или сигнал канала) вызывает command UC.',
      impact: 'calls',
    },
    {
      kind: UI_EDGE_KINDS.leadsTo,
      label: 'Ведёт на экран',
      description:
        'Действие экрана или вариант вклада переводит пользователя на другой экран.',
    },
    {
      kind: UI_EDGE_KINDS.refreshedBy,
      label: 'Перечитывается по событию',
      description:
        'Экран перечитывает данные по событию — по своей записи или записи вклада на нём; записи — в свойствах.',
      props: UI_PROPS.refreshedBy,
      impact: 'launchedBy',
    },
    {
      kind: UI_EDGE_KINDS.notifiedBy,
      label: 'Уведомляется событием',
      description: 'Уведомление отправляется по доменному событию.',
      impact: 'launchedBy',
    },
    {
      kind: UI_EDGE_KINDS.links,
      label: 'Ведёт на экран',
      description: 'Уведомление ведёт получателя на экран.',
    },
    {
      kind: UI_EDGE_KINDS.catches,
      label: 'Перехватывает ошибку',
      description:
        'У экрана, варианта вклада или действия уведомления свой ответ на код отказа; привязка к полю или форме — в свойствах.',
      props: UI_PROPS.catchField,
      impact: 'depends',
    },
    {
      kind: UI_EDGE_KINDS.leads,
      label: 'Ведёт в сторис',
      description:
        'Сторис ведёт в другую сторис: переход на её стартовый экран.',
    },
    {
      kind: UI_EDGE_KINDS.requires,
      label: 'Требует правило',
      description:
        'Сторис показывает человеку доменное правило, которое проверяет UC.',
      impact: 'depends',
    },
    {
      kind: UI_EDGE_KINDS.omits,
      label: 'Не включает сторис',
      description:
        'Приложение UI не включает сторис из связей своих сторис: переходы в неё отрезаны.',
    },
    {
      kind: UI_EDGE_KINDS.redirects,
      label: 'Направляет исход',
      description:
        'Исход сторис ведёт на экран по адресу; цели «назад» и «в начало» ребра не дают.',
    },
    {
      kind: UI_EDGE_KINDS.hosts,
      label: 'Ставит место',
      description:
        'Экран или уведомление ставит место вклада; путь `at` к показу в его данных — в свойствах.',
      props: UI_PROPS.hosts,
      impact: 'depends',
    },
    {
      kind: UI_EDGE_KINDS.plugs,
      label: 'Вкладывает в место',
      description:
        'Вклад потребителя вкладывает в место сервиса: тексты и варианты — по договору места.',
      impact: 'depends',
    },
  ],
};
