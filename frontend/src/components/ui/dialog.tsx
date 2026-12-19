"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Button } from "./button";

type Props = {
  title: string;
  description: string;
  open: boolean;
  close: () => void;
  children: React.ReactNode;
  wide?: boolean;
};

export function Modal({ title, description, open, close, children, wide }: Props) {
  return <Dialog.Root open={open} onOpenChange={(next) => { if (!next) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="backdrop" />
      <Dialog.Content className={wide ? "modal wide" : "modal"}>
        <div className="row spread">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close className="icon-btn" aria-label="Close dialog"><X /></Dialog.Close>
        </div>
        <Dialog.Description className="subtle mb-5">{description}</Dialog.Description>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

type ConfirmProps = Omit<Props, "children"> & {
  action: string;
  onConfirm: () => void;
  pending: boolean;
  danger?: boolean;
  children?: React.ReactNode;
};
export function Confirm({ action, onConfirm, pending, danger, children, ...props }: ConfirmProps) {
  return <Modal {...props}>
    {children}
    <div className="actions justify-end mt-5">
      <Button type="button" variant="outline" onClick={props.close}>Back</Button>
      <Button type="button" variant={danger ? "danger" : "primary"} disabled={pending} onClick={onConfirm}>
        {pending ? "Saving…" : action}
      </Button>
    </div>
  </Modal>;
}
