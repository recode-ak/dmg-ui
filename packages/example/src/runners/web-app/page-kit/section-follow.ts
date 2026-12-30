import type { ModuleShell } from 'dmg-ui/web-ui';

/**
 * Пункт меню ведёт на раздел, который уже открыт соседней областью (по ссылке
 * уведомления): она закрывается, иначе один экран стоял бы дважды. Сначала
 * перейти и тем же тактом закрыть: закрытие вперёд перехода история исполнила
 * бы шагом «Назад», и он отменил бы сам переход.
 */
export const followSection = (
  shell: Pick<ModuleShell<HTMLElement>, 'bars' | 'close' | 'follow'>,
  href: string,
): Promise<void> => {
  const same = shell
    .bars()
    .filter((bar) => bar.closable && bar.open && bar.href === href);
  const going = shell.follow(href);
  for (const { region } of same) shell.close(region);
  return going;
};
