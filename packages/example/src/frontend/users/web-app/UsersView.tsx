import { useSyncExternalStore } from 'react';
import type { ReactViewProps } from '../../web-app-kit/react-module';
import { screenModel } from '../../web-app-kit/screen-model';
import { linesOf } from '../../web-app-kit/screen-views';
import { usersViews } from './users-lines';

const lines = linesOf(usersViews);

export const UsersView = ({ page }: ReactViewProps) => {
  const region = useSyncExternalStore(page.source.subscribe, page.source.get);
  const model = screenModel(region, lines);
  return (
    <section data-screen={model.screen}>
      {model.note !== undefined && <p>{model.note}</p>}
      {model.issues.map((issue) => (
        <p key={issue}>{issue}</p>
      ))}
      {model.lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {model.confirm !== undefined && (
        <>
          <p>{model.confirm.label}</p>
          <button type="button" onClick={() => page.confirm()}>
            Да
          </button>
        </>
      )}
      {model.forms.map((form) => (
        <form
          key={form.name}
          data-form={form.name}
          onSubmit={(event) => {
            event.preventDefault();
            void page.send(form.source);
          }}
        >
          {form.fields.map((field) => (
            <label key={field.key}>
              {field.label}
              <input
                name={field.name}
                defaultValue={field.value}
                onChange={(event) =>
                  field.form.enter(field.name, event.target.value)
                }
              />
              {field.issues.join(' ')}
            </label>
          ))}
          <button type="submit" disabled={form.disabled}>
            {form.label}
          </button>
        </form>
      ))}
      {model.links.map((link) => (
        <a key={link.href} href={link.href}>
          {link.label}
        </a>
      ))}
    </section>
  );
};
