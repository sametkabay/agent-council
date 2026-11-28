import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx.ts";
import { MAX_TOASTS, subscribeOverlays, ToastContext, TOAST_ACTION_MS, TOAST_MS, topOverlay, type ToastInput, type ToastTone } from "./toastContext.ts";

interface ToastItem extends ToastInput {
  id: number;
  tone: ToastTone;
  /** The control that raised the toast, if it is still on the page. A toast closed with focus in it returns focus here. */
  returnTo: HTMLElement | null;
}

const ICONS = { info: Info, success: CircleCheck, danger: CircleAlert } as const;

/** Moves focus out of a toast that is going away: to the control that raised it, else nowhere (the page). */
function leaveToast(returnTo: HTMLElement | null, from: HTMLElement): void {
  if (returnTo && returnTo !== document.body && returnTo.isConnected && !returnTo.closest(".toast-region")) returnTo.focus();
  else from.blur();
}

function ToastView({ toast, closeLabel, onDismiss }: { toast: ToastItem; closeLabel: string; onDismiss: (id: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const total = toast.action ? TOAST_ACTION_MS : TOAST_MS;
  const left = useRef(total);
  const started = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hovered = useRef(false);
  const focused = useRef(false);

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
  // The clock stops only while a mouse is over the toast or keyboard focus is in it. Otherwise it runs out.
  const hold = useCallback(() => (hovered.current || focused.current ? pause() : resume()), [pause, resume]);

  useEffect(() => {
    hold();
    return pause;
  }, [hold, pause]);

  const dismiss = () => {
    const el = root.current;
    const active = document.activeElement;
    if (el && active instanceof HTMLElement && el.contains(active)) leaveToast(toast.returnTo, active);
    onDismiss(toast.id);
  };

  const Icon = ICONS[toast.tone];
  // A touch "hover" is a tap: it never ends on its own, so it must not hold the clock.
  return (
    <div
      ref={root}
      className={cx("toast", `toast--${toast.tone}`)}
      onPointerEnter={(event: { pointerType: string }) => {
        if (event.pointerType === "touch") return;
        hovered.current = true;
        hold();
      }}
      onPointerLeave={(event: { pointerType: string }) => {
        if (event.pointerType === "touch") return;
        hovered.current = false;
        hold();
      }}
      onFocus={() => {
        focused.current = true;
        hold();
      }}
      onBlur={(event) => {
        // Focus moving between the toast's own buttons is still in the toast.
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        focused.current = false;
        hold();
      }}
    >
      <Icon className="toast__icon" size={18} strokeWidth={1.75} aria-hidden="true" />
      <p className="toast__message">{toast.message}</p>
      {toast.action ? (
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            toast.action?.onAction();
            dismiss();
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
      <button type="button" className="toast__close" aria-label={closeLabel} onClick={dismiss}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Toasts at the edge of the screen: at most `MAX_TOASTS` at once, the newest last. Two live regions
 * exist from the start (polite for info and success, assertive for danger), so a screen reader hears
 * what is added to them.
 */
export function ToastProvider({ children, closeLabel }: { children: ReactNode; closeLabel: string }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((toast) => toast.id !== id)), []);
  const show = useCallback((input: ToastInput) => {
    const id = next.current++;
    const tone = input.tone ?? "info";
    const active = document.activeElement;
    const returnTo = active instanceof HTMLElement && active !== document.body && !active.closest(".toast-region") ? active : null;
    setToasts((all) => {
      // The same message again replaces the one on screen (its clock starts over) instead of stacking.
      const rest = all.filter((toast) => !(toast.tone === tone && toast.message === input.message));
      return [...rest, { ...input, id, tone, returnTo }].slice(-MAX_TOASTS);
    });
  }, []);
  const value = useMemo(() => show, [show]);

  const polite = toasts.filter((toast) => toast.tone !== "danger");
  const urgent = toasts.filter((toast) => toast.tone === "danger");
  const modal = useSyncExternalStore(subscribeOverlays, topOverlay, () => null);
  const region = (
    <div className={cx("toast-region", modal && "toast-region--in-dialog")}>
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
