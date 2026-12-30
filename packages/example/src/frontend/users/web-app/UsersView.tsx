import { useMemo, useSyncExternalStore } from 'react';
import type { ReactViewProps } from '../../web-app-kit/react/react-module';
import {
  checkScreen,
  confirmYes,
  declineQuestion,
  pressRow,
  sendForm,
} from '../../web-app-kit/screen-acts';
import {
  formClass,
  questionName,
  screenLayout,
  screenModel,
} from '../../web-app-kit/screen-model';
import type {
  ButtonModel,
  FormModel,
  RowButtonModel,
} from '../../web-app-kit/screen-model.types';
import { ScreenSession } from '../../web-app-kit/screen-session';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { drawsOf } from '../../web-app-kit/screen-views';
import { usersViews } from './users-lines';

/** Надпись кнопки; пока ответ идёт — поверх неё «Отправляем». */
const label = ({ label: text, busy }: ButtonModel) =>
  busy ? (
    <>
      <span className="dmg-label">{text}</span>
      <span className="dmg-busy">{SCREEN_WORDS.sending}</span>
    </>
  ) : (
    text
  );

const late = (busy: boolean) =>
  busy && (
    <p className="dmg-note" data-kind="late" role="status">
      {SCREEN_WORDS.late}
    </p>
  );

/** React отрисовывает замечания следующей задачей. */
const drawn = () => new Promise((resolve) => setTimeout(resolve));

export const UsersView = ({
  page,
  nameOf,
}: ReactViewProps & { nameOf: (uuid: string) => string }) => {
  const draws = useMemo(() => drawsOf(usersViews(nameOf)), [nameOf]);
  const session = ScreenSession.of(page);
  const region = useSyncExternalStore(
    session.source.subscribe,
    session.source.get,
    session.source.get,
  );
  const model = screenModel(region, draws);
  const layout = screenLayout(model);
  const rowButton = (button: RowButtonModel) => (
    <button
      key={button.key}
      type="button"
      className="dmg-alt"
      data-ask={button.key}
      aria-disabled={button.idle || undefined}
      aria-busy={button.busy || undefined}
      onClick={(event) =>
        pressRow(session, button.source, event.currentTarget, drawn)
      }
    >
      {label(button)}
    </button>
  );
  // Полей и свёрнутых форм у экранов людей нет — образец в `FormView.svelte`.
  const formOf = (form: FormModel) => (
    <form
      key={form.name}
      data-form={form.name}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void sendForm(session, form.source, event.currentTarget, drawn);
      }}
    >
      {form.button.why !== undefined ? (
        <small className="dmg-sub" data-why={form.name}>
          {form.button.why}
        </small>
      ) : (
        <>
          <button
            type="submit"
            className={formClass(form)}
            data-ask={form.button.key}
            aria-disabled={form.button.idle || undefined}
            aria-busy={form.button.busy || undefined}
          >
            {label(form.button)}
          </button>
          {late(form.button.busy)}
        </>
      )}
    </form>
  );
  return (
    <section className="app-screen" data-screen={model.screen}>
      {model.before !== undefined && <p className="dmg-sub">{model.before}</p>}
      {model.title !== undefined && (
        <h1 className="dmg-say" tabIndex={-1}>
          {model.title}
        </h1>
      )}
      {model.below !== undefined && <p className="dmg-sub">{model.below}</p>}
      {model.hint !== undefined && <p className="dmg-sub">{model.hint}</p>}
      {model.note !== undefined && (
        <p className="dmg-note" role="status" tabIndex={-1} data-answer="">
          {model.note}
        </p>
      )}
      {model.check !== undefined && (
        <button
          type="button"
          className="dmg-alt"
          aria-disabled={model.check.idle || undefined}
          onClick={(event) => checkScreen(session, event.currentTarget, drawn)}
        >
          {model.check.label ?? SCREEN_WORDS.check}
        </button>
      )}
      {model.issues.map((issue) => (
        <p key={issue} className="dmg-note" tabIndex={-1} data-answer="">
          {issue}
        </p>
      ))}
      {model.confirm !== undefined && (
        // biome-ignore lint/a11y/useSemanticElements: блок получает фокус целиком
        <div
          className="app-question"
          data-question=""
          tabIndex={-1}
          role="group"
          aria-label={questionName(model.confirm)}
        >
          <p className="dmg-part">{model.confirm.label}</p>
          {model.confirm.about !== undefined && (
            <p className="app-about">{model.confirm.about}</p>
          )}
          <p className="dmg-sub">{model.confirm.description}</p>
          <div className="dmg-acts">
            <button
              type="button"
              className="dmg-go"
              aria-disabled={model.confirm.yes.idle || undefined}
              aria-busy={model.confirm.yes.busy || undefined}
              onClick={(event) =>
                confirmYes(session, event.currentTarget, drawn)
              }
            >
              {label(model.confirm.yes)}
            </button>
            <button
              type="button"
              className="dmg-alt"
              aria-disabled={model.confirm.no.idle || undefined}
              onClick={(event) =>
                declineQuestion(session, event.currentTarget, drawn)
              }
            >
              {SCREEN_WORDS.no}
            </button>
          </div>
          {late(model.confirm.yes.busy)}
        </div>
      )}
      {model.facts.length > 0 && (
        <dl className="dmg-facts">
          {model.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {layout.primary.map(formOf)}
      {model.rows.map((row) => (
        <div key={row.map((button) => button.key).join()} className="app-acts">
          {row.map(rowButton)}
          {late(row.some((button) => button.busy))}
        </div>
      ))}
      {(layout.actions.length > 0 || model.links.length > 0) && (
        <div className={layout.acts}>
          {layout.actions.map(formOf)}
          {model.links.map((link) => (
            <a key={link.href} className="dmg-alt" href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
      )}
    </section>
  );
};
