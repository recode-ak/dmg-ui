import type { AddressJson, InputForm, Place } from 'dmg-ui';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';
import { Wizard } from '../wizard/wizard';
import type { WizardTarget } from '../wizard/wizard.types';
import { PREVIEW_EPOCH } from './conversation.const';
import type { WizardPreviewMessage } from './conversation.types';
import { ConversationReplies } from './conversation-replies';
import { OptionLayout } from './option-layout';
import { RefTable } from './ref-table';
import { WizardReplies } from './wizard-replies';

/** Номер, адрес и цель предпросмотра: в ссылки сообщений они не идут. */
const PREVIEW_SERIAL = 0;
const PREVIEW_ADDRESS: AddressJson = { screen: '', params: {} };
const PREVIEW_TARGET: WizardTarget = {
  kind: 'action',
  action: '',
  revision: 0,
};

/**
 * Сообщения мастера без беседы (CH-01, D-UI-136): по форме и месту — шаг
 * каждого поля маршрута и итог. Ссылки кнопок идут в свою таблицу и никуда
 * не ведут; показ, курсор и страницы — дело беседы.
 * @see wizard-limits.test.ts
 */
export class WizardPreview {
  private readonly replies: WizardReplies;

  constructor(views: AppChatViews, capabilities: MessengerCapabilities) {
    this.replies = new WizardReplies(
      new ConversationReplies(
        views,
        new RefTable(PREVIEW_EPOCH),
        new OptionLayout(capabilities.options.max),
      ),
      capabilities,
    );
  }

  /**
   * Шаг по каждому полю маршрута в его порядке, затем итог: у единственного
   * поля итога нет — его место занимает отправка со шага. `at` — имя поля,
   * у итога — пустая строка.
   */
  messages(form: InputForm, place: Place): readonly WizardPreviewMessage[] {
    const wizard = Wizard.start(
      PREVIEW_SERIAL,
      PREVIEW_SERIAL,
      PREVIEW_ADDRESS,
      PREVIEW_TARGET,
      form,
    );
    const steps = form.route().steps.map((step) => {
      wizard.at({ kind: 'field', name: step.name });
      return { at: step.name, message: this.replies.step(wizard, place) };
    });
    if (form.route().steps.length <= 1) return steps;
    wizard.at({ kind: 'summary' });
    return [...steps, { at: '', message: this.replies.step(wizard, place) }];
  }
}
