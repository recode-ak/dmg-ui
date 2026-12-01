import type { MessageOption } from '../message/message.types';
import type { RefIssuer } from './conversation.types';

/** Ссылка кнопок предпросмотра: выдавать её некуда — пустая. */
const PREVIEW_REF = '';

/**
 * Выдаватель ссылок предпросмотра (D-UI-136): кнопки никуда не ведут, акцента
 * у них нет. Своей таблицы ссылок у предпросмотра нет — длину ссылок держит
 * беседа, а мера CH-01 меряет подписи.
 * @see wizard-limits.test.ts
 */
export class PreviewRefs implements RefIssuer {
  /** Ссылка-заглушка: цель не нужна — сообщение живое, пока идёт мера. */
  option(label: string): MessageOption {
    return { ref: PREVIEW_REF, label };
  }
}
