# Подъём школы на 0.48.0 — стаб порта UC (D-UI-204)

**Назначение:** что выпуск 0.48.0 ломает в тестах open-school из-за сверки ответа `StubUcPort`, по именам. Это вход для «Подъёма» в решении выпуска и в CHANGELOG.

Проба: копия `open-school` `e66cc31e1`, ядро 0.26.0, дерево `dmg-ui` ветки против `main` (0.47.0), 2026-12-18. Если дальше в треке стаб поменяется — проба повторяется.

## Настоящие расхождения (сейчас скрыты)

- `getStudentProgress` без `progress.standing` — 122 срабатывания. Ещё бывают пропущены `progress.projects` и `progress.card`.
- `getStudentIdle` без `lapse.mentorAt` — 47 срабатываний.
- `getModulePlace` отвечает кодом `MODULE_NOT_FOUND`, а его нет в `errors` UC и среди ошибок ядра. Клиент восстановил бы такой ответ как `SERVER_INTERNAL`.

## Неполный выход в помощниках миров

Неполный выход отдают:
- `getStream`;
- `listStreams`;
- `listCourses`;
- `getCourse`;
- `listOwnStudents` (`student` пустой);
- `getUsersByIds` (без `createdAt`).

Чинить в помощниках (`*-world.test-kit.ts`), а не в каждом тесте.

## `tsc`: +42 ошибки (файл — число)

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

## `bun test frontend`: 337 падений в 24 файлах (на `main` — 0)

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
