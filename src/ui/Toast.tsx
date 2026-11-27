import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx.ts";
import { subscribeOverlays, ToastContext, TOAST_ACTION_MS, TOAST_MS, topOverlay, type ToastInput, type ToastTone } from "./toastContext.ts";

interface ToastItem extends ToastInput {
  id: number;
  tone: ToastTone;
}

const ICONS = { info: Info, success: CircleCheck, danger: CircleAlert } as const;

function ToastView({ toast, closeLabel, onDismiss }: { toast: ToastItem; closeLabel: string; onDismiss: (id: number) => void }) {
  const total = toast.action ? TOAST_ACTION_MS : TOAST_MS;
  const left = useRef(total);
  const started = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pause = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    left.current -= Date.now() - started.current;
  }, []);
  const resume = useCallback(() => {
    if (timer.current !== null) return;
    started.current = Date.now();
    timer.current = setTimeout(() => onDismiss(toast.id), Math.max(0, left.current));
  }, [onDismiss, toast.id]);

  useEffect(() => {
    resume();
    return pause;
  }, [resume, pause]);

  const Icon = ICONS[toast.tone];
  return (
    // Hover and focus inside the toast hold its timer, so there is time to read it and reach the action.
    <div className={cx("toast", `toast--${toast.tone}`)} onMouseEnter={pause} onMouseLeave={resume} onFocus={pause} onBlur={resume}>
      <Icon className="toast__icon" size={18} strokeWidth={1.75} aria-hidden="true" />
      <p className="toast__message">{toast.message}</p>
      {toast.action ? (
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            toast.action?.onAction();
            onDismiss(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
      <button type="button" className="toast__close" aria-label={closeLabel} onClick={() => onDismiss(toast.id)}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Toasts at the bottom of the page. Two live regions exist from the start (polite for info and
 * success, assertive for danger), so a screen reader hears what is added to them.
 */
export function ToastProvider({ children, closeLabel }: { children: ReactNode; closeLabel: string }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((toast) => toast.id !== id)), []);
  const show = useCallback((input: ToastInput) => {
    const id = next.current++;
    setToasts((all) => [...all.slice(-3), { ...input, id, tone: input.tone ?? "info" }]);
  }, []);
  const value = useMemo(() => show, [show]);

  const polite = toasts.filter((toast) => toast.tone !== "danger");
  const urgent = toasts.filter((toast) => toast.tone === "danger");
  const modal = useSyncExternalStore(subscribeOverlays, topOverlay, () => null);
  const region = (
    <div className="toast-region">
        <div role="status" aria-live="polite" className="toast-stack">
          {polite.map((toast) => (
            <ToastView key={toast.id} toast={toast} closeLabel={closeLabel} onDismiss={dismiss} />
          ))}
        </div>
        <div role="alert" className="toast-stack">
          {urgent.map((toast) => (
            <ToastView key={toast.id} toast={toast} closeLabel={closeLabel} onDismiss={dismiss} />
          ))}
        </div>
    </div>
  );
  return (
    <ToastContext.Provider value={value}>
      {children}
      {modal ? createPortal(region, modal) : region}
    </ToastContext.Provider>
  );
}
