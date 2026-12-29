import { useSyncExternalStore } from 'react';
import type { ReactViewProps } from '../../web-app-kit/react-module';
import { screenModel } from '../../web-app-kit/screen-model';
import type { RowButtonModel } from '../../web-app-kit/screen-model.types';
import { ScreenSession } from '../../web-app-kit/screen-session';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { drawsOf } from '../../web-app-kit/screen-views';
import { usersViews } from './users-lines';

const draws = drawsOf(usersViews);

export const UsersView = ({ page }: ReactViewProps) => {
  const session = ScreenSession.of(page);
  const region = useSyncExternalStore(
    session.source.subscribe,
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
        onClick={() => session.press(button.source)}
      >
        {button.label}
      </button>
    ) : (
      <small key={button.key} className="dmg-sub" data-why={button.name}>
        {button.why}
      </small>
    );
  return (
    <section className="app-screen" data-screen={model.screen}>
      {model.title !== undefined && <h1 className="dmg-say">{model.title}</h1>}
      {model.hint !== undefined && <p className="dmg-sub">{model.hint}</p>}
      {model.note !== undefined && (
        <p className="dmg-note" role="status">
          {model.note}
        </p>
      )}
      {model.issues.map((issue) => (
        <p key={issue} className="dmg-note">
          {issue}
        </p>
      ))}
      {model.confirm !== undefined && (
        <>
          <p>{model.confirm.label}</p>
          <p className="dmg-sub">{model.confirm.description}</p>
          <div className="app-acts">
            <button
              type="button"
              className="dmg-even"
              aria-disabled={model.confirm.yes.idle || undefined}
              onClick={() => session.confirm()}
            >
              {model.confirm.yes.label}
            </button>
            <button
              type="button"
              className="dmg-alt"
              onClick={() => session.decline()}
            >
              {SCREEN_WORDS.no}
            </button>
          </div>
        </>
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
        </div>
      ))}
      {model.forms.map((form) => (
        <form
          key={form.name}
          data-form={form.name}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void session.send(form.source);
          }}
        >
          {form.fields.map((field) => (
            <label key={field.key} className="dmg-field">
              <span>{field.label}</span>
              <input
                name={field.name}
                defaultValue={field.value}
                disabled={field.disabled}
                aria-invalid={field.issues.length > 0 || undefined}
                onChange={(event) => field.binding.onInput(event.target.value)}
              />
              {field.issues.map((issue) => (
                <span key={issue} className="dmg-note" data-kind="wrong">
                  {issue}
                </span>
              ))}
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
              >
                {form.button.label}
              </button>
              {form.button.why !== undefined && (
                <p className="dmg-sub">{form.button.why}</p>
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
