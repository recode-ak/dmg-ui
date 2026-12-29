import { SchemaMark } from 'dmg-core';
import {
  type ActionField,
  FieldDescription,
  type FormJson,
  InputForm,
  type InputSchema,
} from 'dmg-ui';
import type { DraftStore, PageDrafts } from './page-drafts.types';
import { PageFormSent } from './page-form-sent';

const SENSITIVE = new SchemaMark('sensitive');

/** Что нужно, чтобы поднять форму из записи. */
type Restore = NonNullable<Parameters<typeof InputForm.fromJson>[2]> &
  Parameters<InputForm['rebase']>[0];

/**
 * Черновики форм области: запись — выжимка `toJSON()` из введённого. Значение,
 * имя и начальное значение поля с меткой `sensitive` в неё не попадают, схема
 * поля не найдена — поле считается помеченным. У секрета пишется только имя
 * введённого: без него пустое поле после возврата значило бы «оставить как
 * есть», а так форма просит ввести заново. Описания полей и замечания не
 * пишутся: их даёт вид. Введённого нет — записи нет.
 *
 * Запись держит одна живая форма на `DraftStore`: ей возвращают черновик и она
 * его пишет. Копия того же адреса (вторая область) открывается чистой, со своим
 * ключом запроса; держатель забыт — ключ занимает форма, в которую вводят, и
 * пишет поверх прежней записи: сохраняется набранное последним.
 * @see ./page-form-drafts.test.ts
 */
export class PageFormDrafts {
  /** Занятые ключи: у каждого хранилища — кто держит запись. */
  private static readonly held = new WeakMap<
    DraftStore,
    Map<string, InputForm>
  >();

  constructor(private readonly drafts: PageDrafts) {}

  owner(): string {
    return this.drafts.owner();
  }

  /** Зоны времени в ключе нет: смена зоны набранного не прячет. */
  key(address: string, kind: string, name: string): string {
    const owner = encodeURIComponent(this.owner());
    return `dmg:draft:${owner}|${address}|${kind}|${name}`;
  }

  /**
   * Форма из записи; записи нет, её держит другая форма или она не разбирается
   * — `undefined`, негодная стёрта.
   */
  restore(
    key: string,
    input: InputSchema,
    spec: Restore,
  ): InputForm | undefined {
    const { store } = this.drafts;
    if (this.holders().has(key)) return undefined;
    const text = store.read(key);
    if (text === undefined) return undefined;
    try {
      // Метка могла появиться после записи: помеченное в форму не вернётся.
      const saved = PageFormDrafts.filtered(
        JSON.parse(text) as FormJson,
        input,
        spec.fields,
      );
      // Режим правки и версия — только из вида: старая запись их не несёт.
      const { editing: _, ...typed } = saved;
      const form = InputForm.fromJson(
        {
          ...typed,
          fields: spec.fields,
          ...(spec.editing === undefined ? {} : { editing: spec.editing }),
        },
        input,
        spec,
      );
      if (form.ok) {
        form.value.rebase(spec);
        return form.value;
      }
    } catch {
      // Не JSON или не та форма значений: открываем чистую.
    }
    store.remove(key);
    return undefined;
  }

  /**
   * Занять свободный ключ и писать по каждому изменению формы; ответ — отписка,
   * она же освобождает ключ.
   */
  follow(key: string, form: InputForm, input: InputSchema): () => void {
    const holders = this.holders();
    if (!holders.has(key)) holders.set(key, form);
    /** Набранное при прошлом вызове: перечитывание вида — не ввод. */
    let last: string | undefined;
    const stop = form.subscribe(() => {
      const typed = PageFormSent.typed(form.toJSON());
      const before = last;
      last = typed;
      // Первый вызов — текущее состояние: возврат черновика не переписывает.
      if (before === undefined) return;
      if (holders.get(key) !== form) {
        if (holders.has(key) || typed === before) return;
        holders.set(key, form);
      }
      this.write(key, form, input);
    });
    return () => {
      stop();
      if (holders.get(key) === form) holders.delete(key);
    };
  }

  /** Записать форму, если она держит ключ: вне ввода — после нового ключа запроса. */
  keep(key: string, form: InputForm, input: InputSchema): void {
    if (this.holders().get(key) === form) this.write(key, form, input);
  }

  /**
   * Запрос `sent` исполнен или отвергнут как исполненный — его запись
   * стирается. Набранное после отправки (дописано до ответа, в том числе в
   * копии после ухода и возврата) остаётся под новым ключом запроса.
   * `unsent` — сервер этот вход не взял: запись остаётся целиком, с именами
   * секретов.
   */
  settled(
    key: string,
    sent: FormJson,
    input: InputSchema,
    names: ReadonlySet<string>,
    requestId: () => string,
    unsent = false,
  ): void {
    const record = this.record(key);
    if (record === undefined || record.requestId !== sent.requestId) return;
    const saved = PageFormDrafts.excerptOf(sent, input);
    if (
      !unsent &&
      PageFormSent.typed(record, names) === PageFormSent.typed(saved, names)
    ) {
      this.drafts.store.remove(key);
      return;
    }
    const secrets = unsent
      ? [...new Set([...(record.secrets ?? []), ...(saved.secrets ?? [])])]
      : record.secrets;
    this.drafts.store.write(
      key,
      JSON.stringify({ ...record, secrets, requestId: requestId() }),
    );
  }

  private write(key: string, form: InputForm, input: InputSchema): void {
    const excerpt = PageFormDrafts.excerptOf(form.toJSON(), input);
    if (
      excerpt.entered.length > 0 ||
      excerpt.cleared?.length ||
      excerpt.secrets?.length
    ) {
      this.drafts.store.write(key, JSON.stringify(excerpt));
      return;
    }
    // Пишет только держатель ключа: пустая его форма — записи нет, иначе
    // очищенный текст вернулся бы.
    this.drafts.store.remove(key);
  }

  private holders(): Map<string, InputForm> {
    const { store } = this.drafts;
    let holders = PageFormDrafts.held.get(store);
    if (holders === undefined) {
      holders = new Map();
      PageFormDrafts.held.set(store, holders);
    }
    return holders;
  }

  private record(key: string): FormJson | undefined {
    const text = this.drafts.store.read(key);
    if (text === undefined) return undefined;
    try {
      return JSON.parse(text) as FormJson;
    } catch {
      return undefined;
    }
  }

  /** То, что из `toJSON()` идёт в запись. */
  static excerptOf(json: FormJson, input: InputSchema): FormJson {
    return {
      ...PageFormDrafts.filtered(json, input, json.fields),
      fields: [],
      issues: [],
    };
  }

  /** Только введённое и очищенное в полях, которые писать можно. */
  private static filtered(
    json: FormJson,
    input: InputSchema,
    fields: readonly ActionField[],
  ): FormJson {
    const open = new Set(
      fields
        .filter((field) => PageFormDrafts.open(input, field))
        .map((field) => field.name),
    );
    const entered = json.entered.filter((name) => open.has(name));
    return {
      ...json,
      values: Object.fromEntries(
        Object.entries(json.values).filter(([name]) => entered.includes(name)),
      ),
      entered,
      cleared: (json.cleared ?? []).filter((name) => open.has(name)),
      // Имя секрета — не тайна, оно в коде экрана; меткой `sensitive` ядро
      // помечает каждый секрет, поэтому по ней имя не отсеять.
      secrets: (json.secrets ?? []).filter(
        (name) => input.entries[name] !== undefined,
      ),
    };
  }

  /** Можно ли писать значение поля: не секрет, не `sensitive`, схема известна. */
  private static open(input: InputSchema, field: ActionField): boolean {
    // `at` обходит и обёртки: метка на всём входе внутри `v.pipe` тоже видна.
    return (
      !FieldDescription.secret(field) &&
      input.entries[field.name] !== undefined &&
      !SENSITIVE.at(input, [field.name])
    );
  }
}
