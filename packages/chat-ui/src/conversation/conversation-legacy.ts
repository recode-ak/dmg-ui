import * as v from 'valibot';
import type { ConversationSnapshot, RefEntry } from './conversation.types';
import {
  ConversationSnapshotSchema,
  RefEntrySchema,
} from './conversation-snapshot';

/**
 * Читатель снимка беседы версии 1 (D-UI-136): снимок, который
 * писал прод до мастера, читается как снимок версии 2. Черновик прежней
 * версии не разбирается вовсе — отбрасывается целиком, и тогда снимок
 * помечается признаком `interrupted` (беседа один раз ответит
 * `WIZARD_TEXTS.legacy`). Ссылки читаются поэлементно схемой ссылки версии 2:
 * не прошедшие (`skip` и прочие) отбрасываются, нажатие по ним — «Эта кнопка
 * устарела.». Остальные части — по схеме версии 2 как есть; часть не по
 * схеме — снимок не по схеме.
 * @see conversation-legacy.test.ts
 */
export class LegacySnapshot {
  /** Снимок версии 1 — снимок версии 2; не его версия или часть не по схеме — `undefined`. */
  read(raw: unknown): ConversationSnapshot | undefined {
    if (!this.versioned(raw)) return undefined;
    const { draft, ...rest } = raw;
    const refs = this.refs(rest.refs);
    if (refs === undefined) return undefined;
    const parsed = v.safeParse(ConversationSnapshotSchema, {
      ...rest,
      version: 2,
      refs,
    });
    if (!parsed.success) return undefined;
    return draft === undefined
      ? parsed.output
      : { ...parsed.output, interrupted: true };
  }

  /** Объект снимка с номером версии 1; всё прочее — не его версия. */
  private versioned(
    raw: unknown,
  ): raw is Record<string, unknown> & { version: 1 } {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return false;
    }
    return 'version' in raw && raw.version === 1;
  }

  /** Ссылки поэлементно: не прошедшие схему версии 2 отброшены; не массив — `undefined`. */
  private refs(entries: unknown): readonly RefEntry[] | undefined {
    if (!Array.isArray(entries)) return undefined;
    const passed: RefEntry[] = [];
    for (const entry of entries) {
      // В снимке прежней версии «Да» могла нести `input` с открытым секретом:
      // такую ссылку не читаем, нажатие по ней — «Эта кнопка устарела.».
      if (LegacySnapshot.carriedInput(entry)) continue;
      const parsed = v.safeParse(RefEntrySchema, entry);
      if (parsed.success) passed.push(parsed.output);
    }
    return passed;
  }

  /** Ссылка `confirm` с ключом `input` — при любом значении, в том числе пустом. */
  private static carriedInput(entry: unknown): boolean {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return false;
    }
    return 'kind' in entry && entry.kind === 'confirm' && 'input' in entry;
  }
}
