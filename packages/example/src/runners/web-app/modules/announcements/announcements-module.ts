// Модуль `announcements`: вид без фреймворка — список и своё поле под ним.

import {
  MODULE_CONTRACT,
  type ModuleCode,
  type ModuleGiven,
  type ModulePages,
  type PageClient,
} from 'dmg-ui/web-ui';
import {
  type Pending,
  recordTask,
  taskSending,
  UNKNOWN_NOTE,
} from './task-record';

const signed = ({ app }: ModuleGiven) => app.own?.subject !== undefined;

export const announcementsModule = (
  pages: Pick<ModulePages, 'of'>,
  client: Pick<PageClient, 'call'>,
  requestId: () => string = () => crypto.randomUUID(),
): ModuleCode<HTMLElement> => ({
  contract: MODULE_CONTRACT,
  show(target, given, host) {
    const page = pages.of(given);
    const document = target.ownerDocument;
    const list = document.createElement('ul');
    const form = document.createElement('form');
    const field = document.createElement('textarea');
    field.setAttribute('aria-label', 'Записать себе в задачи');
    field.value = typeof given.kept.text === 'string' ? given.kept.text : '';
    const send = document.createElement('button');
    send.textContent = 'Записать себе в задачи';
    const invite = document.createElement('p');
    invite.textContent = 'Чтобы записать, войди';
    const note = document.createElement('p');
    note.setAttribute('role', 'status');
    form.append(field, send, invite, note);
    target.append(list, form);

    const offer = (next: ModuleGiven) => {
      send.hidden = !signed(next);
      invite.hidden = signed(next);
    };
    offer(given);

    field.oninput = () => host.keep('text', field.value || undefined);

    let pending = given.kept.pending as Pending | undefined;
    // Снятый показ не пишет: в черновиках уже набранное новым.
    let removed = false;
    // Ответа прошлый показ не дождался: записано ли, неизвестно.
    if (pending !== undefined && pending.text === field.value) {
      note.textContent = UNKNOWN_NOTE;
    }
    const record = async () => {
      const text = field.value;
      const before = pending;
      const sending = taskSending(text, before, requestId);
      send.disabled = true;
      note.textContent = '';
      try {
        // Ключ сохранён до отправки: уход и перезагрузка его не теряют.
        pending = sending;
        host.keep('pending', pending);
        const result = await recordTask(client, sending, before);
        // Поздний исход: ключ сохранён до отправки, повтор с ним безопасен.
        if (removed) return;
        pending = result.done ? undefined : result.pending;
        host.keep('pending', pending);
        if (!result.done) {
          note.textContent = result.note;
          return;
        }
        // Дописанное, пока шёл ответ, остаётся в поле.
        if (field.value === text) {
          field.value = '';
          host.keep('text', undefined);
        }
        note.textContent = 'Записано — смотри в «Задачах»';
      } catch (error) {
        host.failed(error);
      } finally {
        send.disabled = false;
      }
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!send.hidden && !send.disabled) void record();
    };

    const stop = page.source.subscribe(({ state }) => {
      const data = state.view?.data as
        | { readonly items?: readonly string[] }
        | undefined;
      // Пока область перечитывается, вида может не быть.
      if (data?.items === undefined) return;
      list.replaceChildren(
        ...data.items.map((item) => {
          const line = document.createElement('li');
          line.textContent = item;
          return line;
        }),
      );
    });
    return {
      update: offer,
      remove: () => {
        removed = true;
        stop();
      },
    };
  },
});
