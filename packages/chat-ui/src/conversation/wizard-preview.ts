import type { AddressJson, InputForm, Place } from 'dmg-ui';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { Wizard } from '../wizard/wizard';
import type { WizardTarget } from '../wizard/wizard.types';
import { MIN_OPTIONS } from './conversation.const';
import type { WizardPreviewMessage } from './conversation.types';
import { PreviewRefs } from './preview-refs';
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
 * каждого поля маршрута и итог. Ссылки кнопок никуда не ведут; показ, курсор
 * и страницы — дело беседы. Кнопок мастера на тесном мессенджере
 * (`options.max` меньше `MIN_OPTIONS`) не помещается — сообщений нет.
 * @see wizard-limits.test.ts
 */
export class WizardPreview {
  private readonly replies: WizardReplies;
  /** Кнопок в сообщении хватает мастеру: две навигации и вариант. */
  private readonly measurable: boolean;

  constructor(capabilities: MessengerCapabilities) {
    this.replies = new WizardReplies(new PreviewRefs(), capabilities);
    this.measurable = capabilities.options.max >= MIN_OPTIONS;
  }

  /**
   * Шаг по каждому полю маршрута в его порядке, затем итог: у единственного
   * поля итога нет — его место занимает отправка со шага. `at` — имя поля,
   * у итога — пустая строка.
   */
  messages(form: InputForm, place: Place): readonly WizardPreviewMessage[] {
    if (!this.measurable) return [];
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
