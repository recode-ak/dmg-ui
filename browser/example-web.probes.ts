import type { BrowserPage } from './browser-page';

// Общие приёмы браузерных тестов страницы примера: чтение атрибута, условия
// «фокус на», «в области есть текст», ввод значения как это делает человек
// (событие `input`), замечания поля и журнал отправок по WebSocket страницы.
// Условия — строки для `waitUntil`: ожидание событиями, таймеров нет.

/** Значение атрибута первого элемента по селектору: `null`, если атрибута нет. */
export const attr = (page: BrowserPage, selector: string, name: string) =>
  page.evaluate<string | null>(
    `document.querySelector(${JSON.stringify(selector)}).getAttribute(${JSON.stringify(name)})`,
  );

/** Условие «фокус — на элементе по селектору». */
export const focused = (selector: string) =>
  `document.activeElement?.matches(${JSON.stringify(selector)}) === true`;

/** Условие «в области `region` страницы есть текст `text`». */
export const regionHas = (region: string, text: string) =>
  `document.querySelector('.region-${region}')?.innerText.includes(${JSON.stringify(text)}) === true`;

/** Ставит значение в поле и сообщает странице событием `input`, как ввод человека. */
export const setValue = (page: BrowserPage, selector: string, value: string) =>
  page.evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);

/** Замечания, показанные у поля с элементом ввода по селектору, по порядку. */
export const issuesOf = (page: BrowserPage, selector: string) =>
  page.evaluate<string[]>(
    `[...document.querySelector(${JSON.stringify(selector)}).closest('.field').querySelectorAll('.issues li')].map((item) => item.textContent)`,
  );

/**
 * Подсчёт и журнал отправок по WebSocket страницы: оборачивает `send` до
 * нажатий. Кадры — тексты как ушли на провод.
 */
export const RECORD_SENDS = `(() => {
  window.__sends = 0;
  window.__frames = [];
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (...args) {
    window.__sends += 1;
    window.__frames.push(String(args[0]));
    return send.apply(this, args);
  };
})()`;

/** Сколько кадров ушло на провод с `RECORD_SENDS`. */
export const sends = (page: BrowserPage) =>
  page.evaluate<number>('window.__sends');

/** `requestId` вызовов UC `uc`, ушедших на провод, по порядку. */
export const requestIdsOf = (page: BrowserPage, uc: string) =>
  page.evaluate<string[]>(`window.__frames
    .map((text) => { try { return JSON.parse(text); } catch { return null; } })
    .filter((message) => message?.kind === 'call' && message.call?.uc === ${JSON.stringify(uc)})
    .map((message) => message.call.requestId)`);

/**
 * Обрыв на следующем вызове UC `uc`: кадр записан в журнал, но не отправлен,
 * сокет закрыт; обёртка подсчёта после этого возвращается на место. После
 * обрыва страница переподключается и подписывается заново.
 */
export const dropNextCall = (uc: string) => `(() => {
  const recorder = WebSocket.prototype.send;
  WebSocket.prototype.send = function (...args) {
    const text = String(args[0]);
    let message = null;
    try { message = JSON.parse(text); } catch {}
    if (message?.kind === 'call' && message.call?.uc === ${JSON.stringify(uc)}) {
      window.__sends += 1;
      window.__frames.push(text);
      WebSocket.prototype.send = recorder;
      this.close();
      return;
    }
    return recorder.apply(this, args);
  };
})()`;

/** Условие «после кадра с индексом `index` страница снова подписалась (`watch`): связь восстановлена». */
export const resubscribedAfter = (index: number) =>
  `window.__frames.slice(${index + 1}).some((text) => text.includes('"kind":"watch"'))`;
