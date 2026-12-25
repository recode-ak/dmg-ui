import type { Trace } from 'dmg-core';
import { type AnyUiAppDef, ScreenHelp } from 'dmg-ui';
import type { Message } from '../message/message.types';
import type { MessengerPort } from '../messenger/messenger.types';
import { HelpText } from '../view/help-text';
import type { ScreenComposer } from '../view/screen-composer';
import type { ConversationContexts, HelpEntry } from './conversation.types';
import type { ConversationInput } from './conversation-input';
import type { ConversationLog } from './conversation-log';
import type { ConversationOutput } from './conversation-output';
import type { ConversationReplies } from './conversation-replies';
import type { ConversationScreens } from './conversation-screens';
import type { HelpDeck } from './help-deck';
import { PLATFORM_CARD } from './help-deck.const';
import type { UnrevisedHelpTexts } from './help-deck.types';
import type { RefTable } from './ref-table';

/** Части беседы, на которых работает справка. */
type HelpParts = {
  readonly app: AnyUiAppDef;
  readonly messenger: MessengerPort;
  readonly peer: string;
  readonly refs: RefTable;
  readonly replies: ConversationReplies;
  readonly output: ConversationOutput;
  readonly log: ConversationLog;
  readonly screens: ConversationScreens;
  readonly input: ConversationInput;
  /** Команда прерывания разговора в листе справки. */
  readonly composer: ScreenComposer;
  /** Субъект собеседника — для карточек с правом. */
  readonly contexts: ConversationContexts;
  /** `id` экрана входа home: там справка — карточки. */
  readonly home: string;
  /** Карточки: строятся при первой справке. */
  readonly deck: () => HelpDeck;
  readonly texts: UnrevisedHelpTexts;
};

/**
 * Справка беседы (D-UI-107, D-UI-233) — сообщение вне места, одно из двух. В
 * главном меню (экран входа home без начатого ввода) и без живого экрана —
 * карточки: первая — платформы, за ней карточки UI-модулей, открытые
 * собеседнику. На другом экране и посреди ввода — только справка этого
 * экрана с кнопкой к карточке платформы. Карточка правит то же сообщение (как
 * действие уведомления, D-UI-150), без правки у мессенджера — новым
 * сообщением; «Вернуться» — к делу: вопрос поля живого мастера, вид живого
 * экрана, без экрана — вход home. Живой экран, черновик и путь справка не
 * меняет; положение места сбивает.
 *
 * @see conversation-help.test.ts
 */
export class ConversationHelp {
  private readonly sheet: ScreenHelp;

  constructor(private readonly parts: HelpParts) {
    this.sheet = new ScreenHelp(parts.app);
  }

  /** Сигнал справки: новым сообщением; не дошло — его ссылок в таблице нет. */
  async show(trace: Trace): Promise<void> {
    const { screens, input, replies, composer, texts, home } = this.parts;
    const view = screens.current()?.instance.view();
    const wizard = input.active() !== undefined;
    if (view === undefined || (view.screen === home && !wizard)) {
      await this.aside(await this.card(PLATFORM_CARD, trace));
      return;
    }
    const sheet = composer.talkHelp(this.sheet.of(view), view, wizard);
    await this.aside(
      replies.screenHelp(
        HelpText.of(sheet),
        this.parts.deck().platform,
        texts.resume,
      ),
    );
  }

  /**
   * Нажатие кнопки справки. Кнопка вида без карточки — как сигнал; раздел и
   * оглавление справки прежней версии — первая карточка.
   */
  async press(entry: HelpEntry, trace: Trace): Promise<void> {
    if (entry.to === 'resume') {
      await this.resume(trace);
      return;
    }
    // Без сообщения справки — кнопка вида, а не самой справки.
    if (entry.message === undefined && entry.card === undefined) {
      await this.show(trace);
      return;
    }
    await this.replace(
      entry,
      await this.card(entry.card ?? PLATFORM_CARD, trace),
    );
  }

  /** Карточка `key` среди открытых собеседнику сейчас; закрыта или её нет — первая. */
  private async card(key: string, trace: Trace): Promise<Message> {
    const { replies, screens, texts, log } = this.parts;
    const deck = this.parts.deck();
    const cards = deck.visible(
      deck.guarded() ? await this.subject(trace) : undefined,
      (error) => log.defect({ operation: 'help' }, error),
    );
    return replies.helpCard({
      cards,
      at: Math.max(
        cards.findIndex((card) => card.key === key),
        0,
      ),
      live: screens.current() !== undefined,
      resume: texts.resume,
    });
  }

  /** Субъект собеседника; чтение бросило — субъекта нет: карточка платформы приходит всё равно. */
  private async subject(trace: Trace): Promise<unknown> {
    const { contexts, log } = this.parts;
    try {
      return (await contexts.context(trace)).subject;
    } catch (error) {
      log.defect({ operation: 'help' }, error);
      return undefined;
    }
  }

  /** «Вернуться»: мастер — вопрос заново, живой экран — вид заново последним, иначе — вход home. */
  private async resume(trace: Trace): Promise<void> {
    const { input, screens } = this.parts;
    const wizard = input.active();
    if (wizard !== undefined) {
      await input.reask(wizard);
      return;
    }
    if (screens.current() !== undefined) {
      await screens.show();
      return;
    }
    await screens.home(trace);
  }

  /**
   * Сообщение справки вместо прежнего: мессенджер правит — правка на месте,
   * ссылки прежнего сняты; прислал новое (`edited: false`) — положение
   * сбито. Правки нет или сообщение неизвестно — новым сообщением. Правка
   * не дошла — warn и тоже новым сообщением, прежние кнопки живы.
   */
  private async replace(entry: HelpEntry, message: Message): Promise<void> {
    const { messenger, peer, refs, log, output } = this.parts;
    if (entry.message === undefined || !messenger.capabilities.edit) {
      await this.aside(message);
      return;
    }
    const updated = await messenger.update(peer, entry.message.handle, message);
    if (!updated.ok) {
      log.undelivered('update', updated.error.reason);
      await this.aside(message);
      return;
    }
    const fresh = message.options.map((option) => option.ref);
    refs.drop(entry.message.refs);
    refs.delivered(fresh, updated.value.handle);
    if (!updated.value.edited) output.knock();
  }

  /** Новым сообщением вне места: дошло — записи узнают его, нет — ссылки сняты. */
  private async aside(message: Message): Promise<void> {
    const { refs, output } = this.parts;
    const fresh = message.options.map((option) => option.ref);
    const handle = await output.aside(message);
    if (handle === undefined) refs.drop(fresh);
    else refs.delivered(fresh, handle);
  }
}
