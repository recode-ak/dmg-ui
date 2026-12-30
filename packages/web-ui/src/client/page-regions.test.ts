import { describe, expect, test } from 'bun:test';
import { UiIds } from 'dmg-ui';
import { ExampleUiSetDef, LIST_ID } from 'dmg-ui/example';
import { PAGE_NOTES } from './page-client.const';
import { interrupted } from './page-doubt';
import { PagePlacements } from './page-placements';
import { PageRegions } from './page-regions';
import { PageWords } from './page-words';

describe('PageRegions.join', () => {
  test('область без связи — присоединённое говорит словами без связи', () => {
    const regions = new PageRegions(
      () => undefined,
      new PagePlacements(new UiIds(ExampleUiSetDef), []),
      () => undefined,
      () => undefined,
    );
    regions.opening('main', { screen: LIST_ID, params: { page: 0 } });
    regions.disconnect();

    regions.join('main', PageWords.of(interrupted('ключ'), regions.now()));

    expect(regions.state('main').note).toBe(PAGE_NOTES.interruptedAct);
  });
});
