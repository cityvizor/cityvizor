import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  useState,
  useId,
  Children,
  isValidElement,
  cloneElement,
  type ReactElement,
} from "react";
import { Dialog } from "@base-ui/react/dialog";
import { cva } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
const variants = cva("button", {
  variants: {
    variant: { primary: "primary", secondary: "secondary", danger: "danger" },
  },
  defaultVariants: { variant: "secondary" },
});
export function Button({
  variant,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger";
}) {
  return (
    <button
      type="button"
      {...props}
      className={twMerge(clsx(variants({ variant }), props.className))}
    />
  );
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice" role="status">
      {children}
    </div>
  );
}
export function ErrorMessage({ error }: { error: unknown }) {
  return error ? (
    <div className="error" role="alert">
      {error instanceof Error ? error.message : String(error)}
    </div>
  ) : null;
}
export function Field({
  label,
  children,
  error,
}: {
  label: string;
  children: ReactNode;
  error?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {Children.map(children, (child) =>
        isValidElement(child) &&
        ["input", "select", "textarea"].includes(String(child.type))
          ? cloneElement(
              child as ReactElement<{
                id: string;
                "aria-invalid": boolean;
                "aria-describedby": string | undefined;
              }>,
              {
                id,
                "aria-invalid": !!error,
                "aria-describedby": error ? id + "-error" : undefined,
              },
            )
          : child,
      )}
      {error && (
        <small id={id + "-error"} className="field-error">
          {error}
        </small>
      )}
    </div>
  );
}
export function Modal({
  title,
  open,
  onClose,
  children,
  busy = false,
  sheet = false,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
  sheet?: boolean;
}) {
  const [returnTarget] = useState(() => ({
    element: document.activeElement as HTMLElement | null,
    label: document.activeElement?.getAttribute("aria-label"),
  }));
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup
          className={sheet ? "modal sheet" : "modal"}
          finalFocus={() => {
            if (returnTarget.element?.isConnected) return returnTarget.element;
            return (
              [...document.querySelectorAll<HTMLElement>("[aria-label]")].find(
                (element) =>
                  element.getAttribute("aria-label") === returnTarget.label &&
                  element.getClientRects().length > 0,
              ) ?? true
            );
          }}
        >
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Button disabled={busy} aria-label="Zavřít" onClick={onClose}>
              ×
            </Button>
          </header>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
          <div className="modal-body">{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Confirm({
  title,
  description,
  children,
  onConfirm,
  onClose,
  actionLabel = "Smazat",
  confirmDisabled = false,
}: {
  title: string;
  description: string;
  children?: ReactNode;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  actionLabel?: string;
  confirmDisabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  return (
    <Modal title={title} open onClose={onClose} busy={busy}>
      <p>{description}</p>
      {children}
      <ErrorMessage error={error} />
      <footer>
        <Button disabled={busy} onClick={onClose}>
          Zrušit
        </Button>
        <Button
          variant="danger"
          disabled={busy || confirmDisabled}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
              onClose();
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Ověřuji…" : actionLabel}
        </Button>
      </footer>
    </Modal>
  );
}
