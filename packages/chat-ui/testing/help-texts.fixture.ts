import type { HelpTexts } from 'dmg-ui/chat-ui';

// Тексты справки беседы «своим голосом» продукта: полный набор `HelpTexts`,
// ни одна строка не совпадает со строкой пакета (`HELP_CARD_TEXTS`).
// Слоты — те же: беседа заполняет их подписью отмены и словами команд.

export const PRODUCT_HELP_TEXTS = {
  revision: 1,
  resume: 'К делу',
  label: 'Как тут всё устроено',
  buttons: 'Жми кнопки самого нижнего сообщения.',
  input: 'Когда спрашиваю — пиши ответ. Передумал — «{cancel}».',
  commands: 'Подсказка: {help}, бросить: {cancel}',
  help: 'Подсказка: {help}',
} as const satisfies HelpTexts;
