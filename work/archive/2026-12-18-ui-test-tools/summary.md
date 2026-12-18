# Итог трека 41 — инструменты тестов UI

**Назначение:** итог работы `2026-12-18-ui-test-tools`: что сделано, отклонения, совместимость, очереди, хвосты; фасилитация — после выпуска.

- **Сделано:** все пять заявок трека.
  - R-65, R-54 п. 2 — ответ `StubUcPort` (`RuntimeKit.ucs.answer`, `hold`) типизирован выходом UC. Успех сверяется схемой выхода, код ошибки — по `errors` UC и ошибкам ядра. Отказ экрана пишется в `kit.faults`, ответ-функция — в `console.error` (D-UI-204). Вопросы 1, 2 — A, подтвердил Нурболат.
  - R-54 п. 1, R-59 — примеры вклада `PlugDef.examples` (`given`, `data`, `take`; UI-20). Превью экрана и уведомления с примером вклада на пути места. `ChatExamples` и CH-01 меряют пример вклада на каждом хозяине (D-UI-205); DISC-UI-58 снят.
  - R-41 — правило UI-51 (пример уведомления с `links` задаёт `payload`), `MessengerCapabilities.options.row?`, `DialogRenderer(views, capabilities?, { back? })` (D-UI-206). Вопросы 3, 4 — A, решил координатор.
  - R-53 — дополнение test-designer пакета «тест идёт путём человека», ссылка из [тестов UI](../../../docs/reference/testing.md) (D-UI-207).

  Решения: D-UI-204…D-UI-207 (выпуск `0.48.0`). Ещё: UI-51, DISC-UI-85, DISC-UI-43 с двумя новыми родами, DISC-UI-61 — «Сейчас», гайды, «Готовится».
- **Не взято** (§ 2 spec, отказ принял координатор):
  - DISC-UI-43 — триггер не наступил;
  - DISC-UI-61 — нужно событие учебного домена в `dmg-core`;
  - пример «описание и факты» из R-53 — частное вёрстки карточки.
- **Отклонения** (spec и план приведены к ним в сдачах фаз):
  - Ф1 стартовала до вердиктов проверки плана (журнал);
  - уведомление фикстуры — в отдельном наборе `noteUi`, мастер CH-01 — на своей сцене `long.rename` (Ф2б);
  - клавиатура Telegram режет по `TELEGRAM_LIMITS.row`, а не по возможностям; равенство держит тест; `row: 1` вместо `row: 2` в критерии (Ф3; план приведён).
- **Убыль тестов:** нет. Переписаны ожидания:
  - сбор `ChatExamples` — свои примеры отбираются по `plug === undefined` (Ф2б);
  - список правил до UI-51;
  - снимок `taskCompleted sample` — кнопка перехода.
- **Тесты:** база 9007 → 9059 pass, 0 fail.
- **Мутации:** 168 мутантов, выжило 14:
  - 9 ложных: шум фикстуры, `&&` → `||` в ветвях схемы, прежние числа Telegram;
  - 5 пробелов — все закрыты тестами.
  
  Подробно — `mutations.md`. Это работа пакета: заявка «к сведению» не нужна.
- **Ревью:** проверка spec и плана — одной комнатой. Фазы Ф1, Ф2а, Ф2б, Ф3 — каждая отдельной комнатой (Opus). Вердикты:
  - Ф1, Ф2а — «замечание»;
  - Ф2б, Ф3 — «принять после правок»;
  - Ф4 и закрытие (reviewer, platform-architect, documentalist) — «замечание».
  
  Правки внесены; отчёты ревью — в git (`work/works/2026-12-18-ui-test-tools/reviews/` на `55a4438`).
- **Совместимость:** слом — D-UI-207 «Что сломано». По типам — стаб UC. Тихо: сверка стаба в рантайме, UI-51, сбор `ChatExamples`. Сверка с open-school (`e66cc31e1`) компиляцией на дереве выпуска: база — опоры продукта (`dmg-ui` 0.46.0, ядро 0.25.1), 0 ошибок; на `0.47.0` — 63 (подъём D-UI-203 школа ещё не делала); на `0.48.0` — 105 (+42, все — стаб); `bun test frontend` — 337 падений в 24 файлах; `arch:check` и `docs gen --check` чисты. Перечень по файлам — ниже, «Перечень подъёма школы»; «Подъём» — в решении.
- **Разбор очередей:**
  - DISC-UI-58 снят;
  - DISC-UI-85 заведён (сверка `ReadStub` схемой);
  - DISC-UI-43 дополнен родами «пример вклада ↔ `load`» и «стаб по схеме против правила домена»;
  - DISC-UI-61 — «Сейчас» с превью R-59.
  
  Новых кандидатов журнала нет.
- **Решено без человека:** тактика координатора — диагностика ответа-функции в `console.error`; «Подъём» по именам помощников и трёх расхождений. Переиграть — D-UI-204 «Переиграть».
- **Хвосты:**
  - у школы три настоящих расхождения стаба и UC (`getStudentProgress.progress.standing`, `getStudentIdle.lapse.mentorAt`, `getModulePlace` `MODULE_NOT_FOUND`) — подъём школы, а не пакет;
  - выпуск — `v0.48.0`: тег на `ddc30be`, коммит релиза `4d717a2` (push и тег — координатор);
  - машинные проверки из фасилитации (ниже) — кандидаты в очередь, через координатора.


## Фасилитация

Сбор и разбор — отдельная комната (facilitator, Opus, 193 тыс. токенов, 8 мин), 27 пунктов; отчёт — в git (`work/works/2026-12-18-ui-test-tools/reviews/facilitation.md` на `55a4438`). Замечаний человека нет; его звали дважды — второе сообщение (вопрос 2 после пробы на школе) снималось, отправь вопрос после пробы.

**Уроки Т39** применены в Ф1–Ф3: план и брифы, сдача до ревью с «Отступлениями» и «Пробелами», мутации в каждой фазе, код и документ правила одним коммитом. Не сработали два: «обещание о коде сверено с кодом» (род повторился в Ф1, Ф3, Ф4) и «база сверки — опоры продукта» (отсюда amend D-UI-207). DOC-16 машиной не держал: опора — `dmg-core` 0.26.0, а он вышел в 0.26.1.

**Корень.** У сверки «утверждение → код» не было формы в сдаче: ревьюеру нечего проверить, расхождения он ищет сам — 16 находок из 55. Ф4 (решение выпуска, лист, итог) шла без брифа и сдачи — все 5 важных находок закрытия в ней. Второй корень — машинный: ревьюеры руками ставили мутанты, которых `mutate` не порождает (7 пробелов тестов).

### Что изменили в системе

- `docs/guides/layer-code.md` § 6, «Сдача»: обещания документов фазы — таблицей «утверждение → место кода или тест»; «Что сломано» — построчно против «Совместимости» плана и сдач; «Совместимость» ведёт на `RELEASING.md` п. 4 (тихий слом, проба с базой на опорах продукта). `docs/writing-docs.md` — ссылкой туда вместо своего текста (пункты 4, 6, 12, 13, 20, 24, 27).
- `RELEASING.md` п. 4: решение выпуска — в разделе «Поставка и состав», новые обязательные поля публичных типов — по имени, образец — D-UI-203 (24, 25).
- `work/observations.md`: две строки без случаев за пять работ удалены; род «вопрос уходит до проверки» — третий случай, вопрос человеку; новый род keeper «пункт заявки сужен без строки „не берём“» (4 случая) — вопрос человеку; род tech-lead расширен до «новая логика по схеме данных», второй случай.
- Без текста, применением: фаза документов и выпуска — со сдачей; приглашение ревью фазы — базой снимок прошлого ревью; токены своей комнаты — в журнал на границе стадии.
- Кандидаты координатору (машина): опора `dmg-core` 0.26.1 (DOC-16, D-152); проверки `checks/` — пути `work/` в `docs/`, ссылки в `node_modules/` в файлах поставки, «Уточняет D-UI-n» ↔ хвост «Уточнено»; скрипт пробы на копии продукта (база и дерево); заявка платформе — новые операторы `mutate`.
- Платформе «к сведению» (через координатора): `reviewer.md`, `platform-architect.md` «Совместимость», `design.md` «Вердикты», `extending.md:18`.
## Перечень подъёма школы

Проба: копия `open-school` `e66cc31e1`, ядро 0.26.0, дерево ветки трека.

### Настоящие расхождения (сейчас скрыты)

- `getStudentProgress` без `progress.standing` — 122 срабатывания. Ещё бывают пропущены `progress.projects` и `progress.card`.
- `getStudentIdle` без `lapse.mentorAt` — 47 срабатываний.
- `getModulePlace` отвечает кодом `MODULE_NOT_FOUND`, а его нет в `errors` UC и среди ошибок ядра. Клиент восстановил бы такой ответ как `SERVER_INTERNAL`.

### Неполный выход в помощниках миров

Неполный выход отдают:
- `getStream`;
- `listStreams`;
- `listCourses`;
- `getCourse`;
- `listOwnStudents` (`student` пустой);
- `getUsersByIds` (без `createdAt`).

Чинить в помощниках (`*-world.test-kit.ts`), а не в каждом тесте.

### `tsc`: +42 ошибки (файл — число)

Это стабы, типизированные голым `SerializedResult` или отвечающие неполным выходом.

```
1 frontend/home/logic/src/home-world.test-kit.ts
3 frontend/learning/logic/src/learning-world.test-kit.ts
3 frontend/learning/logic/src/take-pause/pause-term.scode.test.ts
3 frontend/mentoring/logic/src/mentoring-world.test-kit.ts
3 frontend/mentoring/logic/src/set-student-outcome/outcome-due-task.pcode.test.ts
2 frontend/peer-review/logic/src/peer-review-campaigns.test-kit.ts
1 frontend/peer-review/logic/src/read-scope-reviews/scope-reviews.scode.test.ts
2 frontend/peer-review/logic/src/shared/review-input.scode.test.ts
2 frontend/peer-review/logic/src/write-fate-reviews/subject-reviews-task.pcode.test.ts
3 frontend/peer-review/logic/src/write-mentee-review/mentor-review-task.pcode.test.ts
4 frontend/profile/logic/src/profile-world.test-kit.ts
1 frontend/school/logic/src/explore-school/school-hub.scode.test.ts
3 frontend/school/logic/src/explore-school/school-reviews.scode.test.ts
8 frontend/streams/logic/src/keep-student/keep-term.scode.test.ts
2 frontend/streams/logic/src/streams-students-world.test-kit.ts
1 frontend/streams/logic/src/streams-world.test-kit.ts
```

### `bun test frontend`: 337 падений в 24 файлах (на `main` — 0)

Причина каждого падения видна в выводе теста строкой `StubUcPort: ответ <uc> не по схеме выхода: <поле>: …`.

```
frontend/home/logic/src/open-menu/home-menu.scode.test.ts
frontend/learning/logic/src/resume-study/study-stalled-task.pcode.test.ts
frontend/learning/logic/src/shared/program-lesson.scode.test.ts
frontend/learning/logic/src/shared/program-project.scode.test.ts
frontend/learning/logic/src/shared/program-step.scode.test.ts
frontend/learning/logic/src/shared/step-done.scode.test.ts
frontend/learning/logic/src/shared/stream-program.scode.test.ts
frontend/learning/logic/src/shared/study-hub.scode.test.ts
frontend/learning/logic/src/shared/study-progress.scode.test.ts
frontend/learning/logic/src/shared/study-step.scode.test.ts
frontend/learning/logic/src/take-pause/pause-term.scode.test.ts
frontend/mentoring/logic/src/set-student-outcome/outcome-due-task.pcode.test.ts
frontend/profile/logic/src/shared/profile-authoring.scode.test.ts
frontend/profile/logic/src/shared/profile-mentoring.scode.test.ts
frontend/profile/logic/src/shared/profile-reviews.scode.test.ts
frontend/profile/logic/src/view-profile/profile.scode.test.ts
frontend/profile/logic/src/view-profile/profile-windows.test.ts
frontend/questionnaire/logic/src/fill-questionnaire/questionnaire-task.pcode.test.ts
frontend/school/logic/src/explore-school/school-hub.scode.test.ts
frontend/school/logic/src/explore-school/school-reviews.scode.test.ts
frontend/streams/logic/src/choose-next/stream-next.scode.test.ts
frontend/streams/logic/src/keep-student/keep-term.scode.test.ts
frontend/streams/logic/src/keep-student/student-idle-task.pcode.test.ts
frontend/streams/logic/src/view-stream-students/student-card.scode.test.ts
```
