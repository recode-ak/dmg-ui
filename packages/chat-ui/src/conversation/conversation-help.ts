import type { Trace } from 'dmg-core';
import { type AnyUiAppDef, ScreenHelp } from 'dmg-ui';
import type { Message } from '../message/message.types';
import type { MessengerPort } from '../messenger/messenger.types';
import { HelpText } from '../view/help-text';
import type { ScreenComposer } from '../view/screen-composer';
import type { HelpEntry } from './conversation.types';
import type { ConversationInput } from './conversation-input';
import type { ConversationLog } from './conversation-log';
import type { ConversationOutput } from './conversation-output';
import type { ConversationReplies } from './conversation-replies';
import type { ConversationScreens } from './conversation-screens';
import type {
  HelpSection,
  HelpSectionKey,
  UnrevisedHelpTexts,
} from './help-sections.types';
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
  /** Разделы справки о беседе: строятся при первой справке. */
  readonly sections: () => readonly HelpSection[];
  readonly texts: UnrevisedHelpTexts;
};

/**
 * Справка беседы (D-UI-107): сообщение вне места — справка живого экрана
 * (без него — общая) с кнопками разделов справки о беседе. Раздел и «К
 * справке» правят то же сообщение (как действие уведомления, D-UI-150), без
 * правки у мессенджера — новым сообщением; «Вернуться» — к делу: вопрос
 * поля живого мастера, вид живого экрана, без экрана — вход home. Живой
 * экран, черновик и путь справка не меняет; положение места сбивает.
 *
 * @see conversation-help.test.ts
 */
export class ConversationHelp {
  private readonly sheet: ScreenHelp;

  constructor(private readonly parts: HelpParts) {
    this.sheet = new ScreenHelp(parts.app);
  }

  /** Сигнал справки: оглавление новым сообщением; не дошло — его ссылок в таблице нет. */
  async show(): Promise<void> {
    await this.aside(this.message('index'));
  }

  /** Нажатие кнопки справки. Раздела нет у беседы (снимок другой версии) — «кнопка устарела». */
  async press(entry: HelpEntry, trace: Trace): Promise<void> {
    const { to } = entry;
    if (to === 'resume') {
      await this.resume(trace);
      return;
    }
    if (to !== 'index' && !this.parts.sections().some((s) => s.key === to)) {
      await this.parts.output.unknownRef();
      return;
    }
    await this.replace(entry, this.message(to));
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

  /** Оглавление или раздел по нынешнему состоянию беседы: живой экран и мастер — на момент вызова. */
  private message(open: HelpSectionKey | 'index'): Message {
    const { screens, input, replies, composer, texts } = this.parts;
    const live = screens.current();
    const wizard = input.active() !== undefined;
    const view = live?.instance.view();
    const body =
      view === undefined
        ? HelpText.general(this.sheet.general())
        : HelpText.of(composer.talkHelp(this.sheet.of(view), view, wizard));
    return replies.help({
      body,
      sections: this.parts.sections(),
      open,
      live: live !== undefined,
      wizard,
      texts,
    });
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
