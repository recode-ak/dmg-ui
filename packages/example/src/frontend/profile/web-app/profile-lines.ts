import { ModuleViews } from 'dmg-ui/web-ui';
import {
  ProfileSummaryScreenDef,
  ProfileUiModuleDef,
} from '../../../platform/ui';
import { pageLabel } from '../../web-app-kit/screen-model';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { screenShow } from '../../web-app-kit/screen-views';

/**
 * «Мой профиль»: имя заголовком, разделы строками со своими действиями.
 * `opens` — вариант, которым открывают раздел вклада: сам профиль о соседях не
 * знает, его называет приложение; ссылки такого раздела не рисуются.
 */
export const profileViews = (
  nameOf: (uuid: string) => string,
  opens: Readonly<Record<string, string>>,
) =>
  ModuleViews.of(ProfileUiModuleDef, [
    screenShow(ProfileSummaryScreenDef, ({ userId, active, sections }) => {
      const rows = sections.map((section) => {
        const variant = opens[section.plug];
        const opening = variant && `${section.plug}.${variant}`;
        const names = section.variants.map(({ action }) => action);
        const lines = [section.texts.lines ?? []].flat().join(' · ');
        return {
          names,
          opening,
          row: {
            title: pageLabel(String(section.texts.title ?? section.plug)),
            ...(lines === '' ? {} : { detail: lines }),
            forms: opening ? [] : names,
            ...(opening ? { opens: opening } : {}),
          },
        };
      });
      return {
        title: nameOf(userId),
        below: active ? SCREEN_WORDS.accountActive : SCREEN_WORDS.accountOff,
        items: { list: 'sections', none: '', rows: rows.map(({ row }) => row) },
        // «Закрыть» — каркаса; у открываемого раздела вход один — название.
        omit: [
          'close',
          ...rows.flatMap(({ names, opening }) =>
            opening ? names.filter((name) => name !== opening) : [],
          ),
        ],
      };
    }),
  ]);
