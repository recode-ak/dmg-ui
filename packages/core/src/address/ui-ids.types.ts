import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import type { AnySocketDef } from '../manifest/socket-def.types';
import type { AnyStoryDef } from '../manifest/story-def.types';

/** Def, на который ссылается ребро графа: экран, сторис, уведомление или место. */
export type UiTarget =
  | AnyScreenDef
  | AnyStoryDef
  | AnyNotificationDef
  | AnySocketDef;
