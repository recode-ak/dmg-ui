import { describe, expect, it } from 'bun:test';
import { WEB_PATHS } from '../../web/common/web.const';
import { LEAVE_KEY_PREFIX, LEAVE_PATHS } from './leave-paths.const';

describe('LEAVE_PATHS', () => {
  it('те же адреса, что у сервера примера: клиент и сервер не разойдутся', () => {
    const { me, guest, leave } = WEB_PATHS;

    expect(LEAVE_PATHS).toEqual({ me, guest, leave });
  });

  it('приставка ключей прежняя: отметки живых вкладок не теряются', () => {
    expect(LEAVE_KEY_PREFIX).toBe('example-web-app:');
  });
});
