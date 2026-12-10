import type { FormattedText, MessageLink } from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { ChoiceList } from './choice-list';
import type { ViewMessage, ViewOption } from './view.types';

/**
 * Набор показа — что представление получает кроме вида: возможности
 * мессенджера (уложиться в лимиты — решать представлению) и варианты по
 * умолчанию. Набор строит сборщик показа на каждый показ.
 */
export class ViewKit {
  /**
   * @param options доступные действия, затем локальные (подписи из Def),
   *   затем отключённые (`disabled`, подпись с пометкой; действия, затем
   *   локальные), затем «Назад», если путь не пуст. Представление вправе
   *   скрыть, переставить или переподписать любой из них.
   */
  private readonly placed = new Set<string>();

  constructor(
    readonly capabilities: MessengerCapabilities,
    readonly options: readonly ViewOption[],
    private readonly lists: ReadonlyMap<string, ChoiceList> = new Map(),
  ) {}

  /**
   * Блок списка действия выбора `action`, показанного номерами (D-UI-159):
   * строки «`N. строка`» для текста представления. Поставленный здесь блок
   * сборщик показа не дописывает. Действие не номерами или без строк — пусто.
   */
  choices(action: string): string {
    const list = this.lists.get(action);
    if (list === undefined || !list.numbered()) return '';
    this.placed.add(action);
    return list.lines();
  }

  /** Блок списка `action` поставило представление. */
  hasPlaced(action: string): boolean {
    return this.placed.has(action);
  }

  /**
   * Одно сообщение; строка — без стилей; варианты по умолчанию, если не
   * заданы. `links` — кнопки-ссылки (D-UI-142): только у последнего сообщения
   * вида; пустой список — ключа `links` нет.
   */
  message(
    text: string | FormattedText,
    options: readonly ViewOption[] = this.options,
    links: readonly MessageLink[] = [],
  ): ViewMessage {
    return {
      kind: 'text',
      text: typeof text === 'string' ? TextBuilder.of(text) : text,
      options,
      ...(links.length === 0 ? {} : { links }),
    };
  }

  /** Кнопка-ссылка: подпись и адрес как есть — их проверяет край канала. */
  link(label: string, url: string): MessageLink {
    return { label, url };
  }
}
