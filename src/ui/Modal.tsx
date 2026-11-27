import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { IconButton } from "./Button.tsx";
import { cx } from "./cx.ts";
import { popOverlay, pushOverlay } from "./toastContext.ts";

export interface ModalProps {
  open: boolean;
  /** Called for `Esc`, the close button and a click on the scrim. The owner decides whether to close. */
  onClose: () => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Extra class on the `<dialog>`, for sizes and layouts of the owner. */
  className?: string;
  /** No padding in the body: the owner lays out its own regions. */
  flush?: boolean;
}

function showModal(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

function closeModal(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

/**
 * Shared shell of `Dialog` and `Drawer`: a native `<dialog>` opened with `showModal()`, which
 * brings the focus trap, the inert page behind it and `Esc` from the browser. Focus goes to the
 * first `[data-autofocus]` element (else the browser's first focusable one) and comes back to
 * whatever had it when the dialog closes.
 */
export function Modal({ open, onClose, title, closeLabel, children, footer, className, flush }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        returnTo.current = globalThis.document.activeElement as HTMLElement | null;
        showModal(dialog);
        dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
      }
      // Idempotent: a strict-mode remount runs this again on a dialog that is already open.
      pushOverlay(dialog);
    } else {
      popOverlay(dialog);
      if (dialog.open) {
        closeModal(dialog);
        const active = globalThis.document.activeElement;
        const lost = !active || active === globalThis.document.body || dialog.contains(active);
        if (lost && returnTo.current?.isConnected) returnTo.current.focus();
        returnTo.current = null;
      }
    }
  }, [open]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog) popOverlay(dialog);
    };
  }, []);

  const onBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    // The dialog box is the card itself, so a click outside its rectangle is a click on the scrim.
    // A keyboard-made click has no coordinates.
    if (event.target !== event.currentTarget || (event.clientX === 0 && event.clientY === 0)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const outside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    if (outside) onClose();
  };

  return (
    <dialog
      ref={ref}
      className={cx("modal", className)}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={(event) => {
        // The browser closed it (a form with method="dialog"); `open` still says it should be shown.
        // The event arrives a moment after `close()`: if the owner has reopened the dialog since
        // (a second question asked at once), it belongs to the earlier closing and is ignored.
        if (open && !event.currentTarget.open) onClose();
      }}
      onClick={onBackdropClick}
    >
      <header className="modal__header">
        <h2 id={titleId} className="modal__title">
          {title}
        </h2>
        <IconButton label={closeLabel} icon={<X size={20} strokeWidth={1.75} />} tooltipAlign="end" onClick={onClose} />
      </header>
      <div className={cx("modal__body", flush && "modal__body--flush")}>{children}</div>
      {footer ? <footer className="modal__footer">{footer}</footer> : null}
    </dialog>
  );
}
