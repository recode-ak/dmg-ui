import type { HelpTexts } from '../src/conversation/help-sections.types';

// Тексты справки беседы «своим голосом» продукта: полный набор `HelpTexts`,
// ни одна строка не совпадает со строкой пакета (`HELP_SECTION_TEXTS`).
// Слоты — те же: беседа заполняет их подписями и словами команд.

export const PRODUCT_HELP_TEXTS = {
  heading: 'Что умею:',
  index: 'Оглавление',
  resume: 'К делу',
  buttons: {
    revision: 1,
    label: 'Про кнопки',
    last: 'Жми кнопки самого нижнего сообщения.',
    back: 'Кнопка «{back}» вернёт на шаг.',
    stale: 'Старая кнопка скажет, что устарела; «{home}» и «{retry}» — нет.',
  },
  input: {
    revision: 1,
    label: 'Про ввод',
    answer: 'Когда спрашиваю — пиши ответ.',
    steps: 'Листай поля: «{next}» и «{prev}».',
    cancel: 'Передумал — «{cancel}».',
    resume: 'Вернулся к брошенному — «{resume}» или «{restart}».',
  },
  more: {
    revision: 1,
    label: 'Про «Ещё»',
    more: 'Не всё влезло — жми «{more}».',
    numbers: 'Номер строки можно написать.',
  },
  notices: {
    revision: 1,
    label: 'Про мои сообщения',
    first: 'Бывает, пишу сам.',
    press: 'Кнопка в моём сообщении сменит его ответом или останется.',
  },
  commands: {
    revision: 1,
    label: 'Про команды',
    help: 'Подсказка: {command}',
    cancel: 'Бросить: {command}',
    back: 'Шаг назад: {command}',
    start: 'С начала ({entry}): {command}',
    link: 'Ссылка сюда: {command}',
  },
} as const satisfies HelpTexts;
