import { GuestCaller, ok, type Trace, UserCaller } from 'dmg-core';
import type { ExampleUser } from 'dmg-core/testing/example';
import type { RecipientCallers } from 'dmg-ui/server';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';

/**
 * Вызывающие раннера, открытого без входа (D-UI-237): не человек примера —
 * гость, ядро о нём не спрашивают; у человека право `admin` — в памяти сервера.
 */
export class ExampleCallers implements RecipientCallers<ExampleUser> {
  private readonly admins = new Set<string>();

  constructor(private readonly people: RecipientCallers<ExampleUser>) {}

  async resolve(uuid: string, trace: Trace) {
    if (!EXAMPLE_PEOPLE.some((person) => person.uuid === uuid)) {
      return ok(new GuestCaller<ExampleUser>());
    }
    const resolved = await this.people.resolve(uuid, trace);
    if (!resolved.ok || !(resolved.value instanceof UserCaller))
      return resolved;
    return ok(
      new UserCaller<ExampleUser>({
        uuid,
        hasRole: (role) => role === 'admin' && this.isAdmin(uuid),
      }),
    );
  }

  isAdmin(uuid: string): boolean {
    return this.admins.has(uuid);
  }

  setAdmin(uuid: string, on: boolean): void {
    if (on) this.admins.add(uuid);
    else this.admins.delete(uuid);
  }
}
