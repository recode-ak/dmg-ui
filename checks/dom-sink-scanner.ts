import type { SourceFile } from './source-tree';
import type { Violation } from './violation.types';

const NAME = '[\\p{L}\\p{N}_$]';
/** Не часть имени: перед словом нет буквы, цифры, `_`, `$`; член чужого объекта (`el.innerHTML`) — часть проверки. */
const START = `(?<!${NAME})`;
const END = `(?!${NAME})`;

/**
 * Приёмники разметки, исполнения строки и адреса (`innerHTML`, `outerHTML`,
 * `insertAdjacentHTML`, `document.write`, `createContextualFragment`,
 * `DOMParser`, `srcdoc`, `eval(`, `new Function`, `javascript:`, `{@html` и
 * `dangerouslySetInnerHTML` в видах) и адресные
 * (`setAttribute('href'` или `'src'`, `setAttributeNS`, `.href =`, `.src =`,
 * `location`, `window.open`) в раннерах `web` и `web-app` и фронте учебного проекта, и
 * клиенте страничного пакета, панели живого прогона (D-UI-214) без `.test.ts`: строки людей попадают в DOM
 * только текстом, а адрес — только через проверку `ExternalUrl`. Не ловит
 * собранное из частей и вычисляемый ключ (имя атрибута в переменной),
 * голый `open(` (свой помощник может звать `window.open` внутри) и
 * `globalThis.open(` — вызов через псевдоним глобала; часть имени не
 * нарушение, слово в комментарии — нарушение.
 */
export class DomSinkScanner {
  protected static readonly ZONES = [
    'packages/example/src/runners/web/',
    'packages/example/src/runners/web-app/',
    'packages/example/src/frontend/',
    'packages/web-ui/src/client/',
    'packages/web-svelte/src/',
    'packages/tg-bot/live/',
  ];

  protected static readonly SINKS = new RegExp(
    [
      `${START}(?:innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser|srcdoc)${END}`,
      `${START}document\\.write${END}`,
      `${START}eval\\(`,
      `${START}new\\s+Function${END}`,
      `${START}javascript:`,
      `\\{@html${END}`,
      `${START}dangerouslySetInnerHTML${END}`,
    ].join('|'),
    'gu',
  );

  /**
   * Адресные приёмники: `href` и `src` ставятся только там, где адрес прошёл
   * `ExternalUrl`; переходы — только из разобранного адреса.
   */
  protected static readonly ADDRESS_SINKS = new RegExp(
    [
      `${START}setAttribute\\(\\s*['"\`](?:href|src)['"\`]`,
      `${START}setAttributeNS\\(`,
      `\\.href\\s*=(?!=)`,
      `\\.src\\s*=(?!=)`,
      `${START}(?:window\\.)?location(?:\\.href)?\\s*=(?!=)`,
      `${START}(?:window\\.)?location\\.(?:replace|assign)\\(`,
      `${START}window\\.open\\(`,
    ].join('|'),
    'gu',
  );

  /**
   * Места сборки элементов со ссылкой — полные пути от корня репо: адрес
   * здесь проверяет `ExternalUrl`. По концу пути исключение не годится: файл
   * с тем же именем в другом каталоге — не это место.
   */
  protected static readonly ADDRESS_HOMES: readonly string[] = [
    'packages/example/src/runners/web/client/dom-element.ts',
    'packages/example/src/frontend/web-app-kit/plain/plain-draw.ts',
  ];

  scan(files: SourceFile[]): Violation[] {
    const found: Violation[] = [];
    for (const file of files) {
      if (!DomSinkScanner.inZone(file.path)) continue;
      const patterns = DomSinkScanner.ADDRESS_HOMES.includes(file.path)
        ? [DomSinkScanner.SINKS]
        : [DomSinkScanner.SINKS, DomSinkScanner.ADDRESS_SINKS];
      file.lines().forEach((text, index) => {
        for (const pattern of patterns) {
          for (const match of text.matchAll(pattern)) {
            found.push({ file: file.path, line: index + 1, text: match[0] });
          }
        }
      });
    }
    return found;
  }

  protected static inZone(path: string): boolean {
    return (
      !/\.test\.tsx?$/.test(path) &&
      DomSinkScanner.ZONES.some((zone) => path.startsWith(zone))
    );
  }
}
