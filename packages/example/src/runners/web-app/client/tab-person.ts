import type { ClientEnd } from 'dmg-ui/web-ui';
import type { WhoAmI } from './who-am-i';

/** Чем пользуется вкладка: кто за концом и за cookie, принять конец или уйти. */
export type TabPersonSpec = {
  /** С кем вкладка началась; нет — гость. */
  readonly person: string | undefined;
  /** `uuid` субъекта из `hello`; нет субъекта или он не переведён — `undefined`. */
  uuidOf(end: ClientEnd): string | undefined;
  who(): Promise<WhoAmI>;
  attach(end: ClientEnd): Promise<void> | void;
  /** Человек вкладки сменился или вход кончился: снять каркас и перезагрузить. */
  leave(): void;
};

/**
 * Вкладка принадлежит первому своему человеку: набранное им не должно попасть
 * другому — ни в форме, ни в своём поле модуля. Поэтому чужой конец клиент не
 * получает, а страница перезагружается (D-UI-239).
 * @see ./tab-person.test.ts
 */
export class TabPerson {
  /** Последний из пришедших концов: ответ о прежнем уже не действует. */
  private latest: ClientEnd | undefined;
  private left = false;

  constructor(private readonly spec: TabPersonSpec) {}

  /** Новый конец переподключения — до `client.attach`. */
  next(end: ClientEnd): Promise<void> | void {
    if (this.left) return;
    this.latest = end;
    const { person } = this.spec;
    const uuid = this.spec.uuidOf(end);
    // Гость с другим номером — тот же гость.
    if (uuid === person) return this.accept(end);
    if (uuid !== undefined) return this.leave();
    return this.ask(end);
  }

  /**
   * За принятым концом: `context` без субъекта во вкладке человека — выход или
   * сбой перевода; свой конец закрыт, и новый разберёт `next`. Звать после
   * `client.attach`: первые кадры получает первый подписчик.
   */
  watch(end: ClientEnd): void {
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

  /** Субъекта нет, а вкладка человека: решает `/_me`. */
  private async ask(end: ClientEnd): Promise<void> {
    const me = await this.spec.who();
    if (this.left || this.latest !== end) return;
    // Ответа нет — не уходим и чужого не принимаем: спросим на следующем конце.
    if (me.kind !== 'answer') {
      end.close();
      return;
    }
    if (me.who === 'user' && me.uuid === this.spec.person) {
      return this.accept(end);
    }
    this.leave();
  }

  private accept(end: ClientEnd): Promise<void> | void {
    const attached = this.spec.attach(end);
    this.watch(end);
    return attached;
  }

  private leave(): void {
    this.left = true;
    this.spec.leave();
  }
}
