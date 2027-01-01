import type {
  AccessibleNode,
  AxNode,
  KeyDescription,
  PageKey,
  PageModifier,
  PageWindow,
} from './browser-page.types';
import type { CdpConnection } from './cdp-connection';

/** Сколько `waitFor`, `waitUntil` и `back` ждут события страницы, мс. */
const WAIT_MS = 5_000;

/** Как часто `waitUntil` сверяет, не сменился ли фокус, мс. */
const FOCUS_MS = 50;

/** Пауза между повторами удержанной клавиши, мс. */
const REPEAT_MS = 100;

/** Клавиши протокола DevTools: Enter, пробел и «/» несут текст (Enter и пробел вызывают `click` кнопки, «/» вводится в поле). */
const KEYS: Readonly<Record<PageKey, KeyDescription>> = {
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  Slash: { key: '/', code: 'Slash', windowsVirtualKeyCode: 191, text: '/' },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
};

/** Биты модификаторов `Input.dispatchKeyEvent`. */
const MODIFIERS: Readonly<Record<PageModifier, number>> = {
  Alt: 1,
  Ctrl: 2,
  Meta: 4,
  Shift: 8,
};

type EvaluateResult<T> = {
  readonly result: { readonly value?: T };
  readonly exceptionDetails?: {
    readonly text: string;
    readonly exception?: { readonly description?: string };
  };
};

/**
 * Вкладка Chrome: переход, «Назад», выполнение кода в странице, ожидание
 * элемента или условия, клик по селектору и по тексту кнопки, клавиатура,
 * окно с темой, снимок и дерево доступности.
 */
export class BrowserPage {
  private constructor(
    private readonly connection: CdpConnection,
    private readonly sessionId: string,
  ) {}

  /** Создаёт пустую вкладку, подключается к ней и включает события страницы. */
  static async open(connection: CdpConnection): Promise<BrowserPage> {
    const { targetId } = await connection.send<{ targetId: string }>(
      'Target.createTarget',
      { url: 'about:blank' },
    );
    const { sessionId } = await connection.send<{ sessionId: string }>(
      'Target.attachToTarget',
      { targetId, flatten: true },
    );
    await connection.send('Page.enable', undefined, sessionId);
    return new BrowserPage(connection, sessionId);
  }

  /** Открывает адрес и ждёт события загрузки страницы. */
  async goto(url: string): Promise<void> {
    await this.untilLoaded(async () => {
      const { errorText } = await this.connection.send<{ errorText?: string }>(
        'Page.navigate',
        { url },
        this.sessionId,
      );
      if (errorText !== undefined) {
        throw new Error(`Переход на ${url} не удался: ${errorText}`);
      }
    });
  }

  /**
   * Сделать вкладку активной, как щелчком по ней: прежняя получает `hidden`,
   * эта — `visible` и `visibilitychange`.
   */
  async front(): Promise<void> {
    await this.connection.send('Page.bringToFront', undefined, this.sessionId);
  }

  /** Скрипт, который выполнится в каждом следующем документе раньше всех его. */
  async beforeLoad(js: string): Promise<void> {
    await this.connection.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: js },
      this.sessionId,
    );
  }

  /** Выполняет выражение в странице (обещание ждёт) и возвращает значение; исключение страницы — бросок. */
  async evaluate<T = unknown>(js: string): Promise<T> {
    const response = await this.connection.send<EvaluateResult<T>>(
      'Runtime.evaluate',
      { expression: js, returnByValue: true, awaitPromise: true },
      this.sessionId,
    );
    if (response.exceptionDetails !== undefined) {
      const { text, exception } = response.exceptionDetails;
      throw new Error(exception?.description ?? text);
    }
    return response.result.value as T;
  }

  /**
   * Ждёт элемент по селектору: проверка сразу и при каждом изменении DOM
   * (`MutationObserver`) — внутри страницы, без опроса. Не появился за
   * `timeoutMs` (по умолчанию 5 с) — бросок с селектором.
   */
  async waitFor(selector: string, timeoutMs = WAIT_MS): Promise<void> {
    const quoted = JSON.stringify(selector);
    await this.evaluate(`new Promise((resolve, reject) => {
      const found = () => document.querySelector(${quoted}) !== null;
      if (found()) return resolve(true);
      const watcher = new MutationObserver(() => {
        if (!found()) return;
        watcher.disconnect();
        resolve(true);
      });
      watcher.observe(document, { subtree: true, childList: true, attributes: true });
      setTimeout(() => {
        watcher.disconnect();
        reject(new Error('Элемент не появился за ${timeoutMs} мс: ' + ${quoted}));
      }, ${timeoutMs});
    })`);
  }

  /**
   * Ждёт условие — выражение JS в странице: проверка сразу, при каждом
   * изменении DOM (`MutationObserver`), после `popstate` и после `focusin` и
   * `focusout` (когда отработали все их слушатели: адрес, запись и фокус не
   * дают событий DOM). Не выполнилось за `timeoutMs` — бросок с выражением;
   * бросок выражения — дальше. У страницы без фокуса окна браузер событий
   * фокуса не даёт, хотя `activeElement` меняется, а фокус окна Chrome под
   * нагрузкой снимает и с видимой вкладки: смена `activeElement` сверяется
   * ещё и по часам.
   */
  async waitUntil(js: string, timeoutMs = WAIT_MS): Promise<void> {
    const quoted = JSON.stringify(js);
    await this.evaluate(`new Promise((resolve, reject) => {
      const holds = () => Boolean(${js});
      let watcher;
      let timer;
      let pulse;
      const events = ['popstate', 'focusin', 'focusout'];
      const finish = (end) => {
        watcher?.disconnect();
        for (const type of events) removeEventListener(type, later, true);
        clearTimeout(timer);
        clearInterval(pulse);
        end();
      };
      const check = () => {
        try {
          if (holds()) finish(() => resolve(true));
        } catch (error) {
          finish(() => reject(error));
        }
      };
      const later = () => setTimeout(check, 0);
      try {
        if (holds()) return resolve(true);
      } catch (error) {
        return reject(error);
      }
      watcher = new MutationObserver(check);
      watcher.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      for (const type of events) addEventListener(type, later, true);
      let active = document.activeElement;
      pulse = setInterval(() => {
        if (document.activeElement === active) return;
        active = document.activeElement;
        check();
      }, ${FOCUS_MS});
      timer = setTimeout(() => {
        finish(() => reject(new Error('Условие не выполнилось за ${timeoutMs} мс: ' + ${quoted})));
      }, ${timeoutMs});
    })`);
  }

  /**
   * «Назад» браузера: одноразовый слушатель `popstate`, затем
   * `history.back()`; ждёт события. Не пришло за `timeoutMs` — бросок.
   * `back()` за первую запись уводит со страницы — бросок протокола.
   */
  async back(timeoutMs = WAIT_MS): Promise<void> {
    await this.evaluate(`new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        removeEventListener('popstate', arrived);
        reject(new Error('popstate не пришёл за ${timeoutMs} мс'));
      }, ${timeoutMs});
      const arrived = () => {
        clearTimeout(timer);
        resolve(true);
      };
      addEventListener('popstate', arrived, { once: true });
      history.back();
    })`);
  }

  /** Путь и строка запроса текущей страницы. */
  url(): Promise<string> {
    return this.evaluate<string>('location.pathname + location.search');
  }

  /**
   * Нажимает кнопку по видимому тексту внутри `scope` (селектор; все
   * совпавшие элементы). Нет такой кнопки или их несколько — бросок с текстом
   * и областью: нажатие не по той кнопке хуже отказа.
   */
  async clickText(text: string, scope = 'body'): Promise<void> {
    const quotedText = JSON.stringify(text);
    const quotedScope = JSON.stringify(scope);
    await this.evaluate(`(() => {
      const found = [...document.querySelectorAll(${quotedScope})]
        .flatMap((area) => [...area.querySelectorAll('button')])
        .filter((button) => button.getClientRects().length > 0 && button.innerText.trim() === ${quotedText});
      const unique = [...new Set(found)];
      if (unique.length !== 1) {
        throw new Error('Кнопок «' + ${quotedText} + '» в ' + ${quotedScope} + ': ' + unique.length);
      }
      unique[0].click();
    })()`);
  }

  /**
   * Щелчок мышью в середину элемента (`Input.dispatchMouseEvent`), как у
   * человека: фокус переходит, и переехавший под указателем элемент щелчка не
   * получит. `count` — номер щелчка в серии: у второго щелчка двойного
   * `detail` равен 2. Нет элемента — бросок с селектором.
   */
  async mouseClick(selector: string, { count = 1 } = {}): Promise<void> {
    const quoted = JSON.stringify(selector);
    const at = await this.evaluate<{ x: number; y: number }>(`(() => {
      const element = document.querySelector(${quoted});
      if (element === null) throw new Error('Нет элемента: ' + ${quoted});
      element.scrollIntoView({ block: 'center' });
      const box = element.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.connection.send(
        'Input.dispatchMouseEvent',
        { type, ...at, button: 'left', clickCount: count },
        this.sessionId,
      );
    }
  }

  /**
   * Вкладка считает окно своим, даже если Chrome под нагрузкой снял с него
   * фокус: события фокуса и кольцо на месте. Не для тестов ухода со вкладки —
   * `visibilitychange` после этого не приходит (DEBT-UI-148).
   */
  async keepWindowFocus(): Promise<void> {
    await this.connection.send(
      'Emulation.setFocusEmulationEnabled',
      { enabled: true },
      this.sessionId,
    );
  }

  /** Окно заданного размера и тема системы (`prefers-color-scheme`). */
  async view({ width, height, theme, motion }: PageWindow): Promise<void> {
    await this.connection.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      this.sessionId,
    );
    // Полосы прокрутки, как на телефоне, поверх страницы.
    await this.connection.send(
      'Emulation.setScrollbarsHidden',
      { hidden: true },
      this.sessionId,
    );
    await this.connection.send(
      'Emulation.setEmulatedMedia',
      {
        features: [
          { name: 'prefers-color-scheme', value: theme },
          { name: 'prefers-reduced-motion', value: motion ?? 'no-preference' },
        ],
      },
      this.sessionId,
    );
  }

  /** Снимок окна в PNG-файл. */
  async shot(path: string): Promise<void> {
    const { data } = await this.connection.send<{ data: string }>(
      'Page.captureScreenshot',
      { format: 'png' },
      this.sessionId,
    );
    await Bun.write(path, Buffer.from(data, 'base64'));
  }

  /**
   * Enter, удержанный на элементе с фокусом: нажатие, `repeats` повторов
   * клавиатуры и отпускание.
   */
  async hold(key: 'Enter', repeats: number): Promise<void> {
    const { text, ...rest } = KEYS[key];
    for (let sent = 0; sent <= repeats; sent += 1) {
      if (sent > 0) await Bun.sleep(REPEAT_MS);
      await this.connection.send(
        'Input.dispatchKeyEvent',
        { type: 'keyDown', ...rest, text, autoRepeat: sent > 0 },
        this.sessionId,
      );
    }
    await this.connection.send(
      'Input.dispatchKeyEvent',
      { type: 'keyUp', ...rest },
      this.sessionId,
    );
  }

  /** Дожидается элемента и нажимает на него. */
  async click(selector: string): Promise<void> {
    await this.waitFor(selector);
    await this.evaluate(
      `document.querySelector(${JSON.stringify(selector)}).click()`,
    );
  }

  /** Нажимает на элемент, после которого браузер загружает новую страницу (ссылка, отправка формы), и ждёт её загрузки. */
  async clickToLoad(selector: string): Promise<void> {
    await this.waitFor(selector);
    await this.untilLoaded(() => this.click(selector));
  }

  /**
   * Выполняет действие и ждёт загрузки страницы. Событие ждётся с момента до
   * действия, чтобы не пропустить быструю загрузку; если действие бросило,
   * висящее ожидание гасится (иначе его отказ при закрытии сокета никто не
   * обработает), а ошибка действия идёт дальше. Действие может идти и мимо
   * вкладки: перезагрузку вызвал сервер.
   */
  async untilLoaded(action: () => Promise<void>): Promise<void> {
    const loaded = this.connection.once('Page.loadEventFired', this.sessionId);
    try {
      await action();
    } catch (error) {
      loaded.catch(() => undefined);
      throw error;
    }
    await loaded;
  }

  /** Видимый текст элемента; нет элемента — бросок с селектором. */
  async text(selector: string): Promise<string> {
    const quoted = JSON.stringify(selector);
    return this.evaluate<string>(`(() => {
      const element = document.querySelector(${quoted});
      if (element === null) throw new Error('Нет элемента: ' + ${quoted});
      return element.innerText;
    })()`);
  }

  /**
   * Нажимает клавишу в странице (`Input.dispatchKeyEvent`) с модификаторами:
   * нажатие и отпускание; возвращается, когда обработчики отработали.
   */
  async press(
    key: PageKey,
    modifiers: readonly PageModifier[] = [],
  ): Promise<void> {
    const { text, ...rest } = KEYS[key];
    const bits = modifiers.reduce((sum, m) => sum | MODIFIERS[m], 0);
    const description = { ...rest, modifiers: bits };
    const base = { ...description, ...(text === undefined ? {} : { text }) };
    await this.connection.send(
      'Input.dispatchKeyEvent',
      { type: text === undefined ? 'rawKeyDown' : 'keyDown', ...base },
      this.sessionId,
    );
    await this.connection.send(
      'Input.dispatchKeyEvent',
      { type: 'keyUp', ...description },
      this.sessionId,
    );
  }

  /**
   * Печатает текст в элемент с фокусом: приходит `input`, `change` — только
   * при уходе фокуса, как у набора с клавиатуры.
   */
  async insertText(text: string): Promise<void> {
    await this.connection.send('Input.insertText', { text }, this.sessionId);
  }

  /**
   * Нажимает Tab, пока фокус не окажется на элементе по селектору, не более
   * `max` раз. Фокус уже там — без нажатий. Не дошёл — бросок с селектором и
   * числом нажатий.
   */
  async tabTo(selector: string, max = 40): Promise<void> {
    const matches = () =>
      this.evaluate<boolean>(
        `document.activeElement?.matches(${JSON.stringify(selector)}) === true`,
      );
    for (let pressed = 0; pressed < max; pressed += 1) {
      if (await matches()) return;
      await this.press('Tab');
    }
    if (await matches()) return;
    throw new Error(`Tab не дошёл до ${selector} за ${max} нажатий`);
  }

  /**
   * Узел дерева доступности элемента по селектору: роль, имя, описание,
   * отключён ли, доступен ли с клавиатуры. Нет элемента — бросок с
   * селектором. Вызывать последовательно: параллельные запросы ломают
   * идентификаторы узлов.
   */
  async accessibility(selector: string): Promise<AccessibleNode> {
    const { root } = await this.connection.send<{
      root: { nodeId: number };
    }>('DOM.getDocument', { depth: 0 }, this.sessionId);
    const { nodeId } = await this.connection.send<{ nodeId: number }>(
      'DOM.querySelector',
      { nodeId: root.nodeId, selector },
      this.sessionId,
    );
    if (nodeId === 0) throw new Error(`Нет элемента: ${selector}`);
    const { nodes } = await this.connection.send<{
      nodes: readonly AxNode[];
    }>(
      'Accessibility.getPartialAXTree',
      { nodeId, fetchRelatives: false },
      this.sessionId,
    );
    const node = nodes[0];
    if (node === undefined) {
      throw new Error(`Нет узла доступности: ${selector}`);
    }
    const flag = (name: string) =>
      node.properties?.some(
        (property) => property.name === name && property.value.value === true,
      ) ?? false;
    return {
      role: node.role?.value ?? '',
      name: node.name?.value ?? '',
      description: node.description?.value ?? '',
      disabled: flag('disabled'),
      focusable: flag('focusable'),
    };
  }
}
