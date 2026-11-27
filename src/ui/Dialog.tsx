import { cx } from "./cx.ts";
import { Modal, type ModalProps } from "./Modal.tsx";

export interface DialogProps extends ModalProps {
  size?: "sm" | "md" | "lg";
  /** Full screen below 640 px, the phone sheet of the design. */
  sheetOnPhone?: boolean;
}

/** A centred modal card on an opaque surface (readability beats glass). */
export function Dialog({ size = "md", sheetOnPhone = false, className, ...rest }: DialogProps) {
  return <Modal {...rest} className={cx("modal--dialog", `modal--${size}`, sheetOnPhone && "modal--sheet", className)} />;
}
