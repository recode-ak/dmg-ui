import { useSyncExternalStore } from 'react';
import type { ReactViewProps } from '../../web-app-kit/react-module';
import {
  checkScreen,
  confirmYes,
  declineQuestion,
  pressRow,
  sendForm,
} from '../../web-app-kit/screen-acts';
import { screenModel } from '../../web-app-kit/screen-model';
import type {
  ButtonModel,
  RowButtonModel,
} from '../../web-app-kit/screen-model.types';
import { ScreenSession } from '../../web-app-kit/screen-session';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { drawsOf } from '../../web-app-kit/screen-views';
import { usersViews } from './users-lines';

const draws = drawsOf(usersViews);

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

export const UsersView = ({ page }: ReactViewProps) => {
  const session = ScreenSession.of(page);
  const region = useSyncExternalStore(
    session.source.subscribe,
    session.source.get,
    session.source.get,
  );
  const model = screenModel(region, draws);
  const rowButton = (button: RowButtonModel) =>
    button.why === undefined ? (
      <button
        key={button.key}
        type="button"
        className="dmg-alt"
        aria-disabled={button.idle || undefined}
        aria-busy={button.busy || undefined}
        onClick={(event) =>
          pressRow(session, button.source, event.currentTarget, drawn)
        }
      >
        {label(button)}
      </button>
    ) : (
      <small key={button.key} className="dmg-sub" data-why={button.name}>
        {button.why}
      </small>
    );
  return (
    <section className="app-screen" data-screen={model.screen}>
      {model.title !== undefined && (
        <h1 className="dmg-say" tabIndex={-1}>
          {model.title}
        </h1>
      )}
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
          {SCREEN_WORDS.check}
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
          aria-label={model.confirm.label}
        >
          <p>{model.confirm.label}</p>
          <p className="dmg-sub">{model.confirm.description}</p>
          <div className="app-acts">
            <button
              type="button"
              className="dmg-even"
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
      {model.rows.map((row) => (
        <div key={row.map((button) => button.key).join()} className="app-acts">
          {row.map(rowButton)}
          {late(row.some((button) => button.busy))}
        </div>
      ))}
      {model.forms.map((form) => (
        <form
          key={form.name}
          data-form={form.name}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void sendForm(session, form.source, event.currentTarget, drawn);
          }}
        >
          {form.fields.map((field) => (
            <label key={field.key} className="dmg-field">
              <span id={`f-${field.key}-label`}>{field.label}</span>
              <input
                name={field.name}
                aria-labelledby={`f-${field.key}-label`}
                aria-describedby={
                  field.issues.length > 0 ? `f-${field.key}-issues` : undefined
                }
                defaultValue={field.value}
                disabled={field.disabled}
                aria-invalid={field.issues.length > 0 || undefined}
                onChange={(event) => field.binding.onInput(event.target.value)}
              />
              {field.issues.length > 0 && (
                <span id={`f-${field.key}-issues`}>
                  {field.issues.map((issue) => (
                    <span key={issue} className="dmg-note" data-kind="wrong">
                      {issue}
                    </span>
                  ))}
                </span>
              )}
            </label>
          ))}
          {form.fields.length === 0 && form.button.why !== undefined ? (
            <small className="dmg-sub" data-why={form.name}>
              {form.button.why}
            </small>
          ) : (
            <>
              <button
                type="submit"
                className={form.place === 'primary' ? 'dmg-go' : 'dmg-alt'}
                aria-disabled={form.button.idle || undefined}
                aria-busy={form.button.busy || undefined}
                aria-describedby={
                  form.button.why === undefined ? undefined : form.whyId
                }
              >
                {label(form.button)}
              </button>
              {late(form.button.busy)}
              {form.button.why !== undefined && (
                <p className="dmg-sub" id={form.whyId}>
                  {form.button.why}
                </p>
              )}
            </>
          )}
        </form>
      ))}
      {model.links.map((link) => (
        <a key={link.href} className="dmg-alt" href={link.href}>
          {link.label}
        </a>
      ))}
    </section>
  );
};
