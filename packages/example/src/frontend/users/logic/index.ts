// Реестр кода модуля `users` учебного проекта: сборка кода модуля и подмена
// кода карточки (UI-34).

// Классы — для статического подключения: сборка кусками держит код экранов
// во входном куске.
export { AccountSectionPlugCode } from './shared/account-section.pcode';
export { usersCodes } from './users-codes';
export type { UsersCodeOverrides } from './users-codes.types';
export { UserCardScreenCode } from './view-user/user-card.scode';
