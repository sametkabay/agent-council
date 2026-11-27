import { cx } from "./cx.ts";
import { Modal, type ModalProps } from "./Modal.tsx";

export interface DrawerProps extends ModalProps {
  side?: "right" | "bottom";
}

/** A panel sliding in from the right (420 px; full screen on a phone) or up from the bottom. */
export function Drawer({ side = "right", className, ...rest }: DrawerProps) {
  return <Modal {...rest} className={cx("modal--drawer", `modal--drawer-${side}`, className)} />;
}
