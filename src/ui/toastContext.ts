import { createContext, useContext } from "react";

export type ToastTone = "info" | "success" | "danger";

export interface ToastInput {
  tone?: ToastTone;
  message: string;
  action?: { label: string; onAction: () => void };
}

export const TOAST_MS = 5000;
export const TOAST_ACTION_MS = 6000;

export const ToastContext = createContext<((toast: ToastInput) => void) | null>(null);

/** `show({ message })` from anywhere under `ToastProvider`. */
export function useToast(): (toast: ToastInput) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast needs a ToastProvider");
  return show;
}
