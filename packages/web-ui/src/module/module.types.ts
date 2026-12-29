import type { ActionOutcome, AddressJson, LocalOutcome } from 'dmg-ui';
import type { PageRegionName } from '../client/page-client.types';
import type {
  ModuleRegion,
  PageForm,
  PageRowButton,
} from '../view/page-form.types';
import type { ViewSource } from '../view/view-source.types';

export type { ModuleRegion };

/** Паспорт модуля — чистый JSON: всё, что нужно каркасу до кода модуля. */
export type ModulePassport = {
  /** Номер договора, под который собран код. */
  readonly contract: number;
  /** Имя модуля, он же первый сегмент адреса. */
  readonly name: string;
  /** Имя для людей. */
  readonly label: string;
  /** Короткие адреса вида `/programs/:id`. */
  readonly routes: readonly string[];
  readonly menu: readonly {
    readonly label: string;
    readonly href: string;
    readonly icon?: string;
  }[];
};

/** Что модуль знает о приложении. Чистый JSON; любая смена — новое значение. */
export type AppGiven = {
  readonly locale: string;
  readonly timeZone: string;
  readonly theme: 'light' | 'dark';
  readonly link: 'online' | 'offline' | 'signed-out';
  readonly readOnly: boolean;
  /** Только своему модулю. */
  readonly own?: { readonly subject?: unknown; readonly delegate: boolean };
};

/** Неизменяемый снимок того, что дано модулю: только копируемые данные. */
export type ModuleGiven<D = unknown> = {
  readonly app: AppGiven;
  readonly at:
    | {
        readonly kind: 'page';
        readonly region: PageRegionName;
        readonly href: string;
      }
    | { readonly kind: 'place'; readonly place: string; readonly data: D };
  /**
   * Что этот модуль сохранил `ModuleHost.keep`, по именам. Читается один раз,
   * при показе: `update` несёт тот же снимок, своя запись его не вызывает.
   */
  readonly kept: { readonly [name: string]: unknown };
};

/** Что даёт место приложение: `kept` добавляет само место. */
export type ModuleSlotGiven<D = unknown> = Omit<ModuleGiven<D>, 'kept'>;

/** Что каркас даёт одному показу модуля. */
export type ModuleHost = {
  /** Свой у каждого показа: приставка для `id` в разметке. */
  readonly id: string;
  go(href: string): void;
  /**
   * Запомнить набранное в своих полях: вернётся в `given.kept` при следующем
   * показе, в том числе после перезагрузки (если место получило черновики).
   * `undefined` — забыть. Значение — JSON. `kept` общий на модуль, а не на
   * область и не на карточку: у карточки кладите в имя её id. Что сюда
   * класть, решает модуль:
   * пароли и другие чувствительные данные не сохраняйте — каркас их не
   * отличает.
   *
   * Отправляя запись (`PageClient.call`), создайте ключ и сохраните его до
   * вызова: исхода показ может не дождаться. Поздний исход снятого показа
   * `keep` не трогает — там уже набранное новым.
   */
  keep(name: string, draft: unknown): void;
  /** «Я сломался»: каркас уберёт модуль и покажет отказ. */
  failed(error: unknown): void;
};

/** Показанный модуль. */
export type Shown = {
  update(given: ModuleGiven): void;
  remove(): void | Promise<void>;
  /** До него место в `loading`; нет поля — показан сразу. */
  readonly ready?: Promise<void>;
};

/** Код модуля. `Target` — узел, в котором он живёт; `show` синхронный. */
export type ModuleCode<Target> = {
  readonly contract: number;
  show(target: Target, given: ModuleGiven, host: ModuleHost): Shown;
};

/** Модуль для каркаса: паспорт есть сразу, код — по требованию. */
export type ModuleEntry<Target> = {
  readonly passport: ModulePassport;
  load(attempt: number): Promise<ModuleCode<Target>>;
};

/** Каркас создаёт и снимает узел модуля: место о странице ничего не знает. */
export type ModuleHolder<Target> = {
  open(): Target;
  close(target: Target): void;
};

/** Состояния места — единственный перечень. */
export type SlotState =
  | { readonly status: 'empty' }
  | { readonly status: 'loading' | 'shown'; readonly module: string }
  /** Связи нет, а кода ещё нет: он не запрошен и срок не идёт (D-UI-240). */
  | {
      readonly status: 'waiting';
      readonly module: string;
      readonly link: Unlinked;
    }
  | {
      readonly status: 'failed';
      readonly module: string;
      /** `slow` — код едет дольше срока и ещё может приехать. */
      readonly reason: 'unavailable' | 'outdated' | 'crashed' | 'slow';
      /** Нет ключа — связь есть: перезагружать страницу без связи нельзя. */
      readonly link?: Unlinked;
    };

/** Почему связи нет: пропала или кончился вход. */
export type Unlinked = Exclude<AppGiven['link'], 'online'>;

/** Чем кончилась отправка формы модуля. */
export type ModuleSendOutcome =
  | ActionOutcome
  | LocalOutcome
  /** Форма не готова: замечания уже у полей, туда можно поставить фокус. */
  | { readonly kind: 'incomplete' };

/**
 * Модуль и `PageClient`: только своя область и действия над ней. `undefined`
 * — область занята не этим модулем или клиент отказал (отказ — в `faults`).
 * `send` и `press` принимают форму и кнопку из значения `source` — тот самый
 * объект: копия и собранное самим модулем — ошибка в `faults` и `undefined`,
 * отданные видом другого адреса (сменилась карточка) — исход `stale`; вызова
 * в обоих случаях нет. Форма, пережившая обновление того же адреса, уходит с
 * нынешней ревизией, кнопка — с ревизией своего вида.
 */
export type ModulePage = {
  readonly source: ViewSource<ModuleRegion>;
  send(form: PageForm): Promise<ModuleSendOutcome | undefined>;
  press(button: PageRowButton): Promise<ActionOutcome | undefined>;
  confirm(): Promise<ActionOutcome | undefined>;
  /**
   * «Отмена» вопроса своей области. `false` — «Да» уже в пути, вопрос на
   * месте; чужая или пустая область — `true`, ничего не меняется.
   */
  decline(): boolean;
  /**
   * «Проверить» — кнопка рядом с заметкой, пока у состояния области есть
   * `check` (D-UI-248).
   */
  check(): Promise<void>;
  open(address: AddressJson): Promise<void>;
  /**
   * Закрыть свою область; `main` и область, занятая другим модулем, не
   * закрываются.
   */
  close(): void;
};
