import type { ConversationSignal, RefEntry } from './conversation.types';
import type { ConversationOutput } from './conversation-output';
import type { RefTable } from './ref-table';

/** Приход сигнала: отметка нажатия и конец обработки — позвать ровно раз. */
export type Arrival = {
  readonly late: LatePress | undefined;
  readonly answered: () => void;
};

/** Нажатие, пришедшее, пока готовился ответ: экран показа и цель кнопки. */
export type LatePress = { readonly screen: string; readonly target: string };

/**
 * Нажатия на последнем показе экрана-разговора, пришедшие, пока беседа
 * отвечала: ответ сменит вид, и ссылка устареет не по вине человека.
 * Запоминается цель кнопки — после ответа нажимается такая же на новом виде.
 * Та же цель того же человека, пока очередь вопросов не опустела, отмечается
 * раз: вторая такая кнопка, и нового вида тоже, — обычное нажатие.
 *
 * @see late-presses.test.ts
 */
export class LatePresses {
  /** Вопросы в очереди беседы. */
  private asking = 0;
  private readonly taken = new Set<string>();

  constructor(
    private readonly refs: RefTable,
    private readonly output: Pick<ConversationOutput, 'talkView'>,
  ) {}

  /**
   * Сигнал пришёл — до очередей, пока идёт прежний ответ. Нажатие отмечается,
   * вопрос (текст или вход с текстом) считается до конца обработки.
   */
  arrive(signal: ConversationSignal): Arrival {
    const late =
      signal.kind === 'press'
        ? this.claim(signal.sender, signal.ref)
        : undefined;
    return { late, answered: this.queued(signal) };
  }

  private queued(signal: ConversationSignal): () => void {
    // Текст есть у сигнала `text` и у входа с текстом.
    if (!('text' in signal)) return () => {};
    this.asking += 1;
    return () => {
      this.asking -= 1;
      if (this.asking === 0) this.taken.clear();
    };
  }

  /**
   * Отметка нажатия; обычное нажатие — `undefined`. Ключ — с отправителем:
   * личность проверяют позже, и чужое нажатие не занимает отметку владельца.
   */
  private claim(sender: string, ref: string): LatePress | undefined {
    const shown = this.output.talkView();
    if (this.asking === 0) return undefined;
    if (shown === undefined || !shown.refs.includes(ref)) return undefined;
    const target = LatePresses.targetOf(this.refs.entry(ref));
    if (target === undefined) return undefined;
    const key = JSON.stringify([sender, shown.screen, target]);
    if (this.taken.has(key)) return undefined;
    this.taken.add(key);
    return { screen: shown.screen, target };
  }

  /** Ссылка той же кнопки на последнем показе того же экрана. */
  renewed(late: LatePress): string | undefined {
    return this.output
      .talkView()
      ?.refs.find(
        (ref) => LatePresses.targetOf(this.refs.entry(ref)) === late.target,
      );
  }

  /**
   * Что делает кнопка вида — без ссылки, номера экрана, ревизии и подписи;
   * прочие кнопки (мастер, справка, уведомление) повторять не на чем.
   */
  private static targetOf(entry: RefEntry | undefined): string | undefined {
    switch (entry?.kind) {
      case 'action':
      case 'row':
      case 'local':
      case 'back': {
        const { ref, screen, ...rest } = entry;
        return JSON.stringify({ ...rest, revision: 0, label: '' });
      }
      default:
        return undefined;
    }
  }
}
