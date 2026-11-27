import type { Ref } from "react";

export interface FieldError {
  /** `id` of the field the message is about. */
  fieldId: string;
  message: string;
  /** A fix offered next to the message, such as "Enter the key". */
  action?: { label: string; onClick: () => void };
}

/**
 * A danger summary above a form. Focus it (`ref.current?.focus()`) after a failed submit so a
 * screen reader reads it; each line links to its field.
 */
export function ErrorSummary({ title, errors, ref }: { title: string; errors: readonly FieldError[]; ref?: Ref<HTMLDivElement> }) {
  if (errors.length === 0) return null;
  return (
    <div ref={ref} className="error-summary" role="alert" tabIndex={-1}>
      <strong className="error-summary__title">{title}</strong>
      <ul className="error-summary__list">
        {errors.map((error) => (
          <li key={`${error.fieldId}:${error.message}`}>
            <a
              href={`#${error.fieldId}`}
              onClick={(event) => {
                const field = globalThis.document?.getElementById(error.fieldId);
                if (!field) return;
                event.preventDefault();
                field.focus();
              }}
            >
              {error.message}
            </a>
            {error.action ? (
              <button type="button" className="error-summary__action" onClick={error.action.onClick}>
                {error.action.label}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
