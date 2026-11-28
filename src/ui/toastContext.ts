import { createContext, useContext } from "react";

export type ToastTone = "info" | "success" | "danger";

export interface ToastInput {
  tone?: ToastTone;
  message: string;
  action?: { label: string; onAction: () => void };
}

/** No toast stays unattended longer than this; an action keeps it a little longer so it can be reached. */
export const TOAST_MS = 5000;
export const TOAST_ACTION_MS = 6000;
/** Visible at once. A newer toast drops the oldest; the same message again replaces the one on screen. */
export const MAX_TOASTS = 2;

export const ToastContext = createContext<((toast: ToastInput) => void) | null>(null);

/** `show({ message })` from anywhere under `ToastProvider`. */
export function useToast(): (toast: ToastInput) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast needs a ToastProvider");
  return show;
}

/**
 * A modal `<dialog>` sits in the browser's top layer and makes everything outside it inert, so a
 * toast shown while one is open would be unreachable behind it. Modals register here, and the
 * toast region moves into the topmost one for as long as it is open.
 */
const overlays: HTMLElement[] = [];
const overlayListeners = new Set<() => void>();
const notifyOverlays = () => overlayListeners.forEach((listener) => listener());

export function pushOverlay(element: HTMLElement): void {
  if (!overlays.includes(element)) overlays.push(element);
  notifyOverlays();
}

export function popOverlay(element: HTMLElement): void {
  const index = overlays.indexOf(element);
  if (index >= 0) overlays.splice(index, 1);
  notifyOverlays();
}

export function topOverlay(): HTMLElement | null {
  return overlays.at(-1) ?? null;
}

export function subscribeOverlays(listener: () => void): () => void {
  overlayListeners.add(listener);
  return () => void overlayListeners.delete(listener);
}
