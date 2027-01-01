import type { Result } from 'dmg-core';
import type { ServerContext } from 'dmg-ui/server';
import type { LengthUnit, TextLimit } from '../limit/limit.types';
import type { Message, MessageKind } from '../message/message.types';

// Порт мессенджера (D-UI-37): намерения общей части к собеседнику и
// операции сообщества, способ выбирает мессенджер; возможности мессенджера
// (D-UI-38) и разрезы стража лимитов (D-UI-39).

/** Идентификатор показанного сообщения: выдаёт мессенджер, общая часть хранит как есть (JSON). */
export type MessageHandle = string;

/**
 * Handle темы мессенджера (D-UI-140): непрозрачная строка, её не разбирает ни
 * общая часть, ни домен: мессенджер выдаёт его и хранит смысл сам.
 */
export type TopicHandle = string;

/** Причина недоставки — без данных. */
export type UndeliveredReason =
  /** Нет права писать первым сейчас. */
  | 'window'
  /** Собеседник недоступен (запретил, удалён). */
  | 'blocked'
  /** Мессенджер отверг сообщение (форма, лимит) — дефект показа. */
  | 'rejected'
  /** Сбой транспорта или предел частоты — временно. */
  | 'unavailable';

/** Недоставка: только причина. */
export type Undelivered = { readonly reason: UndeliveredReason };

/** Итог операции порта: значение или недоставка. */
export type Delivery<T> = Result<T, Undelivered>;

/** Признаки отправки. */
export type SendOptions = {
  /** Не ответ на сигнал собеседника, а по инициативе (перечитывание по событию). */
  readonly initiative?: boolean;
  /** Без звука уведомления, если у канала он есть. */
  readonly silent?: boolean;
};

/** Итог `update`: handle сообщения на экране и была ли правка на месте. */
export type Updated = {
  readonly handle: MessageHandle;
  readonly edited: boolean;
};

/** Право писать первым. */
export type Initiative =
  /** Писать первым можно всегда. */
  | { readonly kind: 'always' }
  /** После первого входящего — всегда. */
  | { readonly kind: 'afterContact' }
  /** Окно после последнего входящего, мс. */
  | { readonly kind: 'window'; readonly ms: number };

/** Лимиты вариантов сообщения. */
export type OptionLimits = {
  /** Вариантов в сообщении. */
  readonly max: number;
  /** Подпись варианта. */
  readonly label: TextLimit;
  /** Короткая ссылка, символов ASCII (ссылки общей части — `[a-z0-9]`). */
  readonly ref: number;
  /**
   * Кнопок в ряду (D-UI-206); нет — ряд не режется. Снимок `DialogRenderer`
   * режет по нему, как раскладка мессенджера.
   */
  readonly row?: number;
};

/** Вид сигнала сообщества: вступил, вышел, бота добавили, бота убрали, подал заявку. */
export type CommunitySignalKind =
  | 'joined'
  | 'left'
  | 'added'
  | 'removed'
  | 'requested';

/**
 * Сигнал сообщества — данные мессенджера: `community` — непрозрачный handle
 * группы, `member` — личность транспорта участника (вступил или вышел — он
 * сам; бота добавили или убрали — кто это сделал); uuid в сигнале нет. Поля —
 * строки: не строка (числа транспорта) — отказ по пределу.
 */
export type CommunitySignal = {
  /** id апдейта мессенджера; повтор — тот же вид, handle, участник и id: один апдейт бывает у нескольких участников. */
  readonly id: string;
  readonly kind: CommunitySignalKind;
  readonly community: string;
  readonly member?: string;
};

/**
 * Операция сообщества (D-UI-60, D-UI-140, D-UI-141) — человеческая, у узла
 * реакции: темы сюда не входят — у них нет реакции и узла графа.
 */
export type CommunityOperation =
  /** Исключить участника. */
  | 'exclude'
  /** Пригласить человека; мессенджер может её не объявлять. */
  | 'invite'
  /** Принять заявку на вступление. */
  | 'approve'
  /** Отклонить заявку на вступление. */
  | 'decline';

/** Возможности мессенджера: JSON-данные, проверяются `MessengerCapabilitiesSchema`. */
export type MessengerCapabilities = {
  /** Имя для лога и графа. */
  readonly name: string;
  /** Виды сообщений, которые мессенджер показывает; содержит `text`. */
  readonly kinds: readonly MessageKind[];
  /** Правит показанное сообщение на месте. */
  readonly edit: boolean;
  /** Текст без вариантов. */
  readonly text: TextLimit;
  /** Текст сообщения с вариантами. */
  readonly textWithOptions: TextLimit;
  readonly options: OptionLimits;
  /** Нет — ответ на нажатие не показывается. */
  readonly pressAnswer?: TextLimit;
  /** Форма целиком (место; не реализуется). */
  readonly form: boolean;
  readonly initiative: Initiative;
  readonly community: {
    readonly signals: readonly CommunitySignalKind[];
    readonly operations: readonly CommunityOperation[];
    /** Темы сообщества (D-UI-140); поля нет — мессенджер тем не умеет. */
    readonly topic?: { readonly title: TextLimit };
  };
  /**
   * Кнопки-ссылки (D-UI-142): предел длины адреса в байтах UTF-8. Поля нет —
   * мессенджер кнопок-ссылок не умеет: показ ставит ссылку текстом.
   */
  readonly links?: { readonly url: number };
  /**
   * Слова команд беседы — как человек их набирает; поля нет — мессенджер
   * команд не знает, справка о беседе их не называет.
   */
  readonly commands?: MessengerCommands;
};

/**
 * Слова команд беседы у мессенджера: данные, не функции. Команды входа
 * здесь нет: точки входа — таблица проекта.
 */
export type MessengerCommands = {
  /** Справка (сигнал `help`). */
  readonly help: string;
  /** Отмена ввода (сигнал `cancel`). */
  readonly cancel: string;
  /** «Назад» (сигнал `back`). */
  readonly back: string;
  /** Ссылка на экран (сигнал `link`). */
  readonly link: string;
};

/**
 * Порт сообщества: операции над группой (`community` — handle, `member` —
 * личность транспорта) и над темами (`topic` — handle темы, `title` —
 * название, `message` — сообщение без вариантов); способ исполнения выбирает
 * мессенджер. Недоставка — значение; бросок — дефект: исполнитель ловит его и
 * пишет имя ошибки.
 */
export type CommunityPort = {
  /** Исключить участника. */
  exclude(community: string, member: string): Promise<Delivery<void>>;
  /** Пригласить человека. */
  invite(community: string, member: string): Promise<Delivery<void>>;
  /** Принять заявку на вступление. */
  approve(community: string, member: string): Promise<Delivery<void>>;
  /** Отклонить заявку на вступление. */
  decline(community: string, member: string): Promise<Delivery<void>>;
  /** Создать тему: handle новой темы отдаётся вызвавшему (D-UI-140). */
  createTopic(community: string, title: string): Promise<Delivery<TopicHandle>>;
  /** Переименовать тему. */
  renameTopic(
    community: string,
    topic: TopicHandle,
    title: string,
  ): Promise<Delivery<void>>;
  /** Удалить тему. */
  deleteTopic(community: string, topic: TopicHandle): Promise<Delivery<void>>;
  /** Написать в тему; вариантов у такого сообщения нет. */
  writeTopic(
    community: string,
    topic: TopicHandle,
    message: Message,
  ): Promise<Delivery<void>>;
};

/** Порт мессенджера: намерения общей части, способ выбирает мессенджер. Недоставка — значение, не бросок. */
export type MessengerPort = {
  readonly capabilities: MessengerCapabilities;
  /** Новое сообщение. */
  show(
    peer: string,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<MessageHandle>>;
  /** Показанное сообщение должно выглядеть так: правка на месте или новое (тогда `edited: false` и новый handle). */
  update(
    peer: string,
    handle: MessageHandle,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<Updated>>;
  /** Варианты сообщения больше не действуют: убрать варианты, отметить нажатое или ничего; `message` — вид после ухода с прежними вариантами; `chosen` — ref нажатого. */
  retire(
    peer: string,
    handle: MessageHandle,
    message: Message,
    chosen?: string,
  ): Promise<Delivery<void>>;
  /** Нажатие принято (с текстом); ответа нет в возможностях — ничего, итог `ok`. */
  answer(peer: string, press: string, text?: string): Promise<Delivery<void>>;
  /**
   * Уведомление: всегда по инициативе; способ (обычное сообщение, шаблон) —
   * мессенджера. `send.silent` — прислать без звука (D-UI-291); у мессенджера
   * без такой возможности третьего параметра нет, весть идёт со звуком.
   */
  notify(
    peer: string,
    message: Message,
    send?: Pick<SendOptions, 'silent'>,
  ): Promise<Delivery<MessageHandle>>;
  /**
   * Удалить сообщение собеседника в его диалоге: `handle` — handle входящего
   * сообщения из сигнала `text` того же собеседника. Беседа зовёт его, когда
   * текст пришёл в поле-секрет (`F.secret`): значение не остаётся в
   * переписке. Члена нет — мессенджер не удаляет; недоставка (нет права,
   * сообщение слишком старое) — значение, ответ собеседнику она не меняет.
   */
  erase?(peer: string, handle: MessageHandle): Promise<Delivery<void>>;
  /** Показать собеседнику, что ответ готовится; гаснет сам. Члена нет — мессенджер не умеет. Не бросает. */
  busy?(peer: string): Promise<Delivery<void>>;
  /** Операции сообщества; нет — мессенджер их не исполняет. */
  readonly community?: CommunityPort;
};

/** Операция порта — для записи лога стража и недоставки беседы. */
export type MessengerOperation =
  | 'show'
  | 'update'
  | 'retire'
  | 'answer'
  | 'notify'
  | 'erase'
  | 'busy';

/** Имя лимита возможностей. */
export type LimitName =
  | 'text'
  | 'textWithOptions'
  | 'options'
  | 'label'
  | 'pressAnswer'
  | 'link';

/** Разрез при подгонке: какой лимит сработал и на какой длине. */
export type LimitCut = {
  readonly limit: LimitName;
  readonly max: number;
  /** У `options` нет. */
  readonly unit?: LengthUnit;
  /** Исходная длина или число вариантов. */
  readonly length: number;
  /** Номер варианта у `label` или ссылки у `link`, с нуля среди оставленных. */
  readonly index?: number;
};

/** Подогнанное значение и разрезы по порядку. */
export type Fitted<T> = {
  readonly value: T;
  readonly cuts: readonly LimitCut[];
};

/** Сборка стража лимитов. */
export type LimitedMessengerSpec = {
  readonly port: MessengerPort;
  readonly logger: ServerContext['logger'];
};
