// Модуль `announcements`: вид без фреймворка — список и своё поле рядом.

import {
  MODULE_CONTRACT,
  type ModuleCode,
  type ModuleGiven,
  type ModulePages,
  type PageClient,
} from 'dmg-ui/web-ui';
import { SCREEN_WORDS } from '../../../../frontend/web-app-kit/screen-texts.const';
import {
  type Pending,
  recordTask,
  taskSending,
  UNKNOWN_NOTE,
} from './task-record';

const SEND = 'Записать в задачи';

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
    const layout = document.createElement('div');
    const main = document.createElement('div');
    const heading = document.createElement('h1');
    heading.textContent = 'Объявления';
    const list = document.createElement('ul');
    const aside = document.createElement('div');
    const section = document.createElement('section');
    const part = document.createElement('h2');
    part.textContent = 'Записать себе';
    const form = document.createElement('form');
    const label = document.createElement('label');
    const caption = document.createElement('span');
    caption.textContent = 'Что не забыть';
    const field = document.createElement('textarea');
    field.setAttribute('rows', '3');
    field.value = typeof given.kept.text === 'string' ? given.kept.text : '';
    const send = document.createElement('button');
    send.textContent = SEND;
    const note = document.createElement('p');
    note.setAttribute('role', 'status');
    const late = document.createElement('p');
    late.setAttribute('role', 'status');
    late.setAttribute('data-kind', 'late');
    late.textContent = SCREEN_WORDS.late;
    late.hidden = true;
    label.append(caption, field);
    form.append(label, send, note, late);
    section.append(part, form);
    aside.append(section);
    main.append(heading, list);
    layout.append(main);
    target.append(layout);
    target.className = 'app-screen';
    main.className = 'app-screen';
    heading.className = 'dmg-say';
    list.className = 'dmg-rows';
    aside.className = 'app-aside';
    part.className = 'dmg-part';
    label.className = 'dmg-field';
    send.className = 'dmg-go';
    note.className = 'dmg-note';
    late.className = 'dmg-note';

    // Пока ответ идёт: второе нажатие не принимается, кнопка говорит об этом.
    let sendingNow = false;
    const busy = (now: boolean) => {
      sendingNow = now;
      late.hidden = !now;
      if (!now) {
        send.removeAttribute('aria-busy');
        send.removeAttribute('aria-disabled');
        send.textContent = SEND;
        return;
      }
      send.setAttribute('aria-busy', 'true');
      send.setAttribute('aria-disabled', 'true');
      const label = document.createElement('span');
      label.className = 'dmg-label';
      label.textContent = SEND;
      const wait = document.createElement('span');
      wait.className = 'dmg-busy';
      wait.textContent = SCREEN_WORDS.sending;
      send.replaceChildren(label, wait);
    };

    // Записывать некуда, пока не вошёл: у гостя формы на странице нет.
    const offer = (next: ModuleGiven) => {
      if (!signed(next)) {
        aside.remove();
        layout.className = '';
        return;
      }
      // Стоящий узел заново не вставляется: фокус из поля пропал бы.
      if (!aside.isConnected) layout.append(aside);
      layout.className = 'app-beside';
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
      busy(true);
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
        busy(false);
      }
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!sendingNow) void record();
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
