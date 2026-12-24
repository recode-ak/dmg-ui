import type { DataOf } from 'dmg-ui';
import { ChatViews, ScreenPresenter } from 'dmg-ui/chat-ui';
import type { AgentScreenDef, AgentUi } from './agent-ui';
import type { AgentTexts } from './agent-ui.types';
import { afterWords, sinceWords } from './until-words';

/** Текст по тому, что показывает экран; новое `say` без текста — ошибка типа. */
const textOf = (
  data: DataOf<AgentScreenDef>,
  texts: AgentTexts,
  timeZone: string,
): string => {
  switch (data.say) {
    case 'answer':
      return data.answer.text;
    case 'monthLimit':
      return texts.monthLimit(sinceWords(data.until, timeZone));
    case 'paused':
      return data.again === true
        ? texts.pausedAgain(afterWords(data.until, timeZone))
        : texts.paused;
    case 'invitation':
    case 'dayLimit':
    case 'failed':
    case 'changed':
      return texts[data.say];
  }
};

/**
 * Представление разговора: текст по тому, что показывает экран, и варианты
 * без «Спросить» — вопрос пишут текстом.
 */
export const AgentView = (ui: AgentUi) =>
  ScreenPresenter.of(ui.screen, {
    render: ({ data, context }, kit) => {
      // Данных нет только у отказанного вида.
      const text =
        data === undefined
          ? ui.texts.failed
          : textOf(data, ui.texts, context.timeZone);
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
