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

/**
 * What is left of each toast's time, kept by the provider and not by the views: moving the region
 * into or out of a dialog remounts every view, and a view-local clock would start over each time.
 */
interface Clocks {
  left: (id: number) => number;
  set: (id: number, ms: number) => void;
}

const ICONS = { info: Info, success: CircleCheck, danger: CircleAlert } as const;

const FOCUSABLE = "[data-autofocus], button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])";

/** `focus()` fails without a word on an inert or hidden element, so the only proof is where focus ended up. */
function takeFocus(el: HTMLElement): boolean {
  el.focus();
  return document.activeElement === el;
}

/** A candidate worth a try: not in the toasts, not disabled, not hidden or inert. */
function canTry(el: HTMLElement): boolean {
  return !el.closest(".toast-region") && !el.matches(":disabled") && !el.closest("[hidden], [inert], [aria-hidden='true']");
}

/**
 * Moves focus out of a toast that is going away: to the control that raised it. A control behind an
 * open modal is inert and cannot take focus, so then focus goes into the modal: to its
 * `[data-autofocus]` control first, then to the first control that really takes it. Only when none
 * does is focus released to the page.
 */
function leaveToast(returnTo: HTMLElement | null, from: HTMLElement): void {
  const modal = topOverlay();
  const usable = returnTo && returnTo !== document.body && returnTo.isConnected && !returnTo.closest(".toast-region");
  if (usable && (!modal || modal.contains(returnTo))) {
    if (takeFocus(returnTo)) return;
  }
  if (modal) {
    const candidates = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(canTry);
    const preferred = candidates.filter((el) => el.hasAttribute("data-autofocus"));
    for (const el of [...preferred, ...candidates.filter((other) => !preferred.includes(other))]) {
      if (takeFocus(el)) return;
    }
  }
  from.blur();
}

function ToastView({ toast, clocks, closeLabel, onDismiss }: { toast: ToastItem; clocks: Clocks; closeLabel: string; onDismiss: (id: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const started = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hovered = useRef(false);
  const focused = useRef(false);

  const pause = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    clocks.set(toast.id, clocks.left(toast.id) - (Date.now() - started.current));
  }, [clocks, toast.id]);
  const resume = useCallback(() => {
    if (timer.current !== null) return;
    started.current = Date.now();
    timer.current = setTimeout(() => onDismiss(toast.id), Math.max(0, clocks.left(toast.id)));
  }, [onDismiss, toast.id, clocks]);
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
      data-toast-id={toast.id}
      className={cx("toast", `toast--${toast.tone}`, toast.action !== undefined && "toast--with-action")}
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
  // The list as last committed by `show` and `dismiss`, so `show` can see what its newcomer pushes out.
  const current = useRef<ToastItem[]>([]);
  const left = useRef(new Map<number, number>());
  const clocks = useMemo<Clocks>(() => ({ left: (id) => left.current.get(id) ?? 0, set: (id, ms) => void (left.current.has(id) && left.current.set(id, ms)) }), []);

  const update = useCallback((all: ToastItem[]) => {
    current.current = all;
    for (const id of left.current.keys()) if (!all.some((toast) => toast.id === id)) left.current.delete(id);
    setToasts(all);
  }, []);
  const dismiss = useCallback((id: number) => update(current.current.filter((toast) => toast.id !== id)), [update]);
  const show = useCallback((input: ToastInput) => {
    const id = next.current++;
    const tone = input.tone ?? "info";
    const active = document.activeElement;
    // The toast that holds focus, if any (the Undo button of one toast can raise the next).
    const holder = active instanceof HTMLElement ? active.closest<HTMLElement>("[data-toast-id]") : null;
    const held = holder ? current.current.find((toast) => String(toast.id) === holder.dataset.toastId) : undefined;
    // With focus in another toast there is no raiser to read off the page: the newcomer takes over
    // that toast's, so closing it later still hands focus back to the control behind both.
    const raiser = active instanceof HTMLElement && active !== document.body && !active.closest(".toast-region") ? active : null;
    const returnTo = raiser ?? held?.returnTo ?? null;
    // The same message again replaces the one on screen (its clock starts over) instead of stacking.
    const rest = current.current.filter((toast) => !(toast.tone === tone && toast.message === input.message));
    const fresh: ToastItem = { ...input, id, tone, returnTo };
    left.current.set(id, input.action ? TOAST_ACTION_MS : TOAST_MS);
    const all = [...rest, fresh].slice(-MAX_TOASTS);
    // A toast that goes while it holds focus (pushed out, or replaced) must not drop focus on the page.
    const lost = held && !all.includes(held) ? held : undefined;
    if (lost && active instanceof HTMLElement) leaveToast(lost.returnTo, active);
    update(all);
  }, [update]);
  const value = useMemo(() => show, [show]);

  const polite = toasts.filter((toast) => toast.tone !== "danger");
  const urgent = toasts.filter((toast) => toast.tone === "danger");
  const modal = useSyncExternalStore(subscribeOverlays, topOverlay, () => null);
  const region = (
    <div className={cx("toast-region", modal && "toast-region--in-dialog")}>
      <div role="status" aria-live="polite" className="toast-stack">
        {polite.map((toast) => (
          <ToastView key={toast.id} toast={toast} clocks={clocks} closeLabel={closeLabel} onDismiss={dismiss} />
        ))}
      </div>
      <div role="alert" className="toast-stack">
        {urgent.map((toast) => (
          <ToastView key={toast.id} toast={toast} clocks={clocks} closeLabel={closeLabel} onDismiss={dismiss} />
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
