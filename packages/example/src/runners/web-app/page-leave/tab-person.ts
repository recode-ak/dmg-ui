import type { ClientEnd } from 'dmg-ui/web-ui';
import type { WhoAmI } from './who-am-i';

/** Чем пользуется вкладка: кто за концом и за cookie, принять конец или уйти. */
export type TabPersonSpec = {
  /** С кем вкладка началась (`TabPerson.personOf`); нет — гость. */
  readonly person: string | undefined;
  /** `uuid` субъекта из `hello`; нет субъекта или он не переведён — `undefined`. */
  uuidOf(end: ClientEnd): string | undefined;
  who(): Promise<WhoAmI>;
  attach(end: ClientEnd): Promise<void> | void;
  /**
   * Человек вкладки сменился: снять каркас и перезагрузить. `himself` — он
   * вышел сам, а не просто пришёл другой.
   */
  leave(himself: boolean): void;
  /** Взять пропуск гостя: вкладке гостя нечем соединяться. */
  guest(): Promise<void>;
  /** Вход человека кончился: соединяться больше нечем, набранное остаётся. */
  signOut(): void;
  /** Стоит ли отметка выхода этого человека (`LeaveMark`). */
  marked(uuid: string): boolean;
};

/** Что ответ `/_me` значит для вкладки. */
type Verdict = 'unknown' | 'same' | 'nobody' | 'signed-out' | 'other';

/**
 * Вкладка принадлежит первому своему человеку: набранное им не должно попасть
 * другому — ни в форме, ни в своём поле модуля. Поэтому чужой конец клиент не
 * получает, а страница перезагружается (D-UI-239). Кончившийся вход — не
 * другой человек: вкладка остаётся как есть и говорит об этом, пока по возврату
 * на неё не окажется, что вошёл другой. Вышедший сам —
 * уходит: на это указывает отметка выхода. Человек
 * вкладки — из `hello`, а если субъекта там нет (сбой сервера) — из `/_me`:
 * вошедший гостем не становится.
 * @see ./tab-person.test.ts
 */
export class TabPerson {
  /** Последний из пришедших концов: ответ о прежнем уже не действует. */
  private latest: ClientEnd | undefined;
  /** Вкладка ушла или вход кончился: соединениям больше нечего решать. */
  private over = false;
  /** Вкладка ушла: второй раз не уходит. */
  private gone = false;
  private asking = false;

  constructor(private readonly spec: TabPersonSpec) {}

  /** Человек вкладки: субъект первого `hello`, иначе вошедший по `/_me`. */
  static personOf(hello: string | undefined, me: WhoAmI): string | undefined {
    if (hello !== undefined) return hello;
    return me.kind === 'answer' && me.who === 'user' ? me.uuid : undefined;
  }

  /** Новый конец переподключения — до `client.attach`. */
  next(end: ClientEnd): Promise<void> | void {
    if (this.over) {
      end.close();
      return;
    }
    this.latest = end;
    const { person } = this.spec;
    const uuid = this.spec.uuidOf(end);
    // Гость с другим номером — тот же гость.
    if (uuid === person) return this.accept(end);
    if (uuid !== undefined) return this.leave();
    return this.ask(end);
  }

  /**
   * Первый конец вкладки — после `reconnector.follow`: обрыв должен быть
   * увиден. Человек есть, а субъекта в `hello` нет — конец закрыт, один раз:
   * новое соединение вернёт права, а если нет — его разберёт `next`.
   */
  first(end: ClientEnd): void {
    if (this.spec.person !== undefined && this.spec.uuidOf(end) === undefined) {
      end.close();
      return;
    }
    this.watch(end);
  }

  /**
   * За принятым концом: `context` без субъекта во вкладке человека — выход или
   * сбой перевода; свой конец закрыт, и новый разберёт `next`. Звать после
   * `client.attach`: первые кадры получает первый подписчик.
   */
  private watch(end: ClientEnd): void {
    end.onMessage((message) => {
      if (
        this.spec.person !== undefined &&
        message.kind === 'context' &&
        message.context.subject === undefined
      ) {
        end.close();
      }
    });
  }

  /**
   * Попытка соединения не удалась: кончился ли вход, видно только по `/_me` —
   * отказ ворот от обрыва не отличить. Один запрос за раз.
   */
  async failed(): Promise<void> {
    if (this.over || this.asking) return;
    this.asking = true;
    try {
      const verdict = this.verdict(await this.spec.who());
      if (this.over) return;
      if (verdict === 'nobody') await this.spec.guest();
      else if (verdict === 'signed-out') this.signOut();
      else if (verdict === 'other') this.leave();
    } finally {
      this.asking = false;
    }
  }

  /**
   * Вернулся на вкладку после «Вход закончился»: в браузере мог войти другой, а
   * экран прежнего на виду — тогда уход. Тот же, никто, нет ответа — вкладка как
   * есть: набранное остаётся.
   */
  async returned(): Promise<void> {
    // Вход не кончался — решают соединения.
    if (!this.over || this.gone || this.asking) return;
    this.asking = true;
    try {
      if (this.verdict(await this.spec.who()) === 'other') this.leave();
    } finally {
      this.asking = false;
    }
  }

  /** Свой «Выйти» принят сервером: уход и без отметки. */
  leftHere(): void {
    this.leave(true);
  }

  /**
   * Отметка могла появиться в другой вкладке: своя — уход. Годится и после
   * «Вход закончился» — соединение могло оборваться раньше отметки.
   */
  checkLeft(): void {
    if (this.leftByMark()) this.leave();
  }

  private leftByMark(): boolean {
    const { person } = this.spec;
    return person !== undefined && this.spec.marked(person);
  }

  /** Субъекта нет, а вкладка человека: решает `/_me`. */
  private async ask(end: ClientEnd): Promise<void> {
    const verdict = this.verdict(await this.spec.who());
    if (this.over || this.latest !== end) return;
    // Тот же человек: субъекта нет из-за сбоя его перевода.
    if (verdict === 'same') return this.accept(end);
    // Ответа нет — не уходим и чужого не принимаем: спросим на следующем конце.
    end.close();
    if (verdict === 'signed-out') this.signOut();
    else if (verdict === 'other') this.leave();
  }

  private verdict(me: WhoAmI): Verdict {
    const { person } = this.spec;
    if (me.kind !== 'answer') return 'unknown';
    if (me.who === 'user') return me.uuid === person ? 'same' : 'other';
    if (person !== undefined) return 'signed-out';
    return me.who === 'none' ? 'nobody' : 'same';
  }

  private accept(end: ClientEnd): Promise<void> | void {
    const attached = this.spec.attach(end);
    this.watch(end);
    return attached;
  }

  private leave(himself = this.leftByMark()): void {
    this.over = true;
    if (this.gone) return;
    this.gone = true;
    this.spec.leave(himself);
  }

  private signOut(): void {
    if (this.leftByMark()) {
      this.leave();
      return;
    }
    this.over = true;
    this.spec.signOut();
  }
}
