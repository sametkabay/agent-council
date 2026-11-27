import { Eye, EyeOff, LoaderCircle, CircleAlert } from "lucide-react";
import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { cx } from "./cx.ts";
import { IconButton } from "./Button.tsx";

interface FieldShellProps {
  label: string;
  hint?: string;
  /** The error text. Setting it marks the control invalid and wires it up for screen readers. */
  error?: string;
  /** Shows a small spinner at the right while the value is being checked. */
  checking?: boolean;
  mono?: boolean;
}

function FieldFrame({
  id,
  label,
  hint,
  error,
  children,
  trailing,
}: {
  id: string;
  label: string;
  hint: string | undefined;
  error: string | undefined;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <div className="field__control">
        {children}
        {trailing}
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="field__hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="field__error">
          <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

const describedBy = (id: string, hint?: string, error?: string): string | undefined => {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return ids || undefined;
};

export type TextFieldProps = FieldShellProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & { id?: string; ref?: Ref<HTMLInputElement>; trailing?: ReactNode };

export function TextField({ label, hint, error, checking, mono, id: given, className, ref, trailing, ...rest }: TextFieldProps) {
  const auto = useId();
  const id = given ?? auto;
  return (
    <FieldFrame
      id={id}
      label={label}
      hint={hint}
      error={error}
      trailing={
        checking ? (
          <span className="field__spinner" aria-hidden="true">
            <LoaderCircle className="spin" size={16} strokeWidth={1.75} />
          </span>
        ) : (
          trailing
        )
      }
    >
      <input
        ref={ref}
        id={id}
        className={cx("input", mono && "input--mono", error && "input--invalid", className)}
        aria-invalid={error ? true : undefined}
        aria-busy={checking || undefined}
        aria-describedby={describedBy(id, hint, error)}
        {...rest}
      />
    </FieldFrame>
  );
}

export type TextareaProps = Omit<FieldShellProps, "checking"> &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> & { id?: string; ref?: Ref<HTMLTextAreaElement> };

export function Textarea({ label, hint, error, mono, id: given, className, ref, ...rest }: TextareaProps) {
  const auto = useId();
  const id = given ?? auto;
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <textarea
        ref={ref}
        id={id}
        className={cx("input", "input--area", mono && "input--mono", error && "input--invalid", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        {...rest}
      />
    </FieldFrame>
  );
}

/** A text field with a show/hide toggle. The value is masked until the user asks. */
export function PasswordField({
  showLabel,
  hideLabel,
  ...rest
}: { showLabel: string; hideLabel: string } & Omit<TextFieldProps, "type" | "trailing">) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      {...rest}
      type={shown ? "text" : "password"}
      autoComplete="off"
      spellCheck={false}
      trailing={
        <IconButton
          className="field__toggle"
          size="sm"
          label={shown ? hideLabel : showLabel}
          aria-pressed={shown}
          icon={shown ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
          tooltip={false}
          onClick={() => setShown(!shown)}
        />
      }
    />
  );
}
