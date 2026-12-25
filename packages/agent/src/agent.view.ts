import { ChatViews, ScreenPresenter } from 'dmg-ui/chat-ui';
import type { AgentUi } from './agent-ui';

/**
 * Представление разговора: текст по тому, что показывает экран, и варианты
 * без «Спросить» — вопрос пишут текстом.
 */
export const AgentView = (ui: AgentUi) =>
  ScreenPresenter.of(ui.screen, {
    render: ({ data }, kit) => {
      // Данных нет только у отказанного вида.
      const text =
        data?.say === 'answer'
          ? data.answer.text
          : ui.texts[data?.say ?? 'failed'];
      return kit.message(
        text,
        kit.options.filter(
          (option) => !('name' in option) || option.name !== 'ask',
        ),
      );
    },
    // Ключ постоянный: ответ остаётся в беседе после «Выйти» и перехода, а в
    // снимок идёт хеш этого слова, не текст ответа.
    history: () => 'agent',
  });

/** Реестр представлений UI-модуля агента. */
export const agentChatViews = (ui: AgentUi): ChatViews =>
  ChatViews.of(ui.module, [AgentView(ui)]);
