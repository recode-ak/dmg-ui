import { useSyncExternalStore } from 'react';
import type { ReactViewProps } from '../../web-app-kit/react-module';

export const UsersView = ({ store }: ReactViewProps) => {
  const model = useSyncExternalStore(store.subscribe, store.get);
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
          <button type="button" onClick={store.confirm}>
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
            void store.send(form);
          }}
        >
          {form.fields.map((field) => (
            <label key={field.key}>
              {field.label}
              <input
                name={field.name}
                defaultValue={field.value}
                onChange={(event) => store.enter(field, event.target.value)}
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
