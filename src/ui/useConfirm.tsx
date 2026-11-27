import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { TextField } from "./Field.tsx";

export interface AskOptions {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** The user must type this word before the confirm button works (the "reset everything" guard). */
  requireText?: string;
  requireLabel?: string;
}

export interface Confirm {
  /** Opens the question. Resolves `true` on confirm, `false` on every other way out. */
  ask: (options: AskOptions) => Promise<boolean>;
  /** Render this once, outside any other dialog. */
  element: ReactNode;
}

/**
 * One confirm dialog a screen can ask many questions with: `if (await ask({...})) doIt()`. It is
 * rendered by the owner next to its own dialog rather than inside it, so two native dialogs never nest.
 */
export function useConfirm(labels: { cancel: string; close: string }): Confirm {
  // The options stay after the dialog closes, so it never flashes empty while it goes.
  const [state, setState] = useState<{ options: AskOptions; open: boolean } | null>(null);
  const [typed, setTyped] = useState("");
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const fieldId = useId();

  const settle = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setState((current) => (current ? { ...current, open: false } : current));
  }, []);

  const ask = useCallback((options: AskOptions) => {
    // A question asked over an open one cancels the first.
    resolver.current?.(false);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setTyped("");
      setState({ options, open: true });
    });
  }, []);

  const shown = state?.options;
  const needed = shown?.requireText;
  const element =
    state && shown ? (
      <ConfirmDialog
        open={state.open}
        title={shown.title}
        confirmLabel={shown.confirmLabel}
        cancelLabel={labels.cancel}
        closeLabel={labels.close}
        danger={shown.danger ?? false}
        confirmDisabled={needed !== undefined && typed.trim().toUpperCase() !== needed.toUpperCase()}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      >
        <div className="confirm__body">{shown.body}</div>
        {needed !== undefined ? (
          <TextField
            id={fieldId}
            label={shown.requireLabel ?? needed}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
          />
        ) : null}
      </ConfirmDialog>
    ) : null;

  return { ask, element };
}
