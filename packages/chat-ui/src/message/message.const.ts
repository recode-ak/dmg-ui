import { TEXT_STYLES } from 'dmg-ui/text';
import type {
  Accent,
  MessageKind,
  MomentShow,
  TextStyle,
} from './message.types';

/** Все виды сообщения. */
export const MESSAGE_KINDS = [
  'text',
  'image',
  'audio',
  'video',
  'document',
] as const satisfies readonly MessageKind[];

export { TEXT_STYLES };

/** Строчные стили: на строчный код и блок кода снаружи не действуют. */
export const INLINE_STYLES: readonly TextStyle[] = ['bold', 'italic', 'strike'];

/** Перевод строки, которым построитель ставит блок на целые строки. */
export const LINE_BREAK = '\n';

/** Все акценты варианта. */
export const ACCENTS = [
  'primary',
  'positive',
  'danger',
] as const satisfies readonly Accent[];

/**
 * Длина адреса ссылки (`MessageLink.url`, фрагмент `TextFragment.link`): предел
 * снимка беседы и, через схему возможностей, `capabilities.links.url` — адрес
 * длиннее не пережил бы перезапуск.
 */
export const MAX_LINK_URL = 2048;

/** Все виды показа момента. */
export const MOMENT_SHOWS = [
  'date',
  'time',
  'dateTime',
  'relative',
] as const satisfies readonly MomentShow[];
