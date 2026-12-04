import { useRef, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { MoreHorizontal } from "lucide-react";
export interface RowAction {
  label: string;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
}
export function ActionMenu({
  label,
  actions,
}: {
  label: string;
  actions: RowAction[];
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Menu.Root open={open} onOpenChange={setOpen}>
      <Menu.Trigger
        ref={trigger}
        className="button secondary icon-button"
        aria-label={label}
      >
        <MoreHorizontal size={18} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="menu-positioner">
          <Menu.Popup className="action-menu">
            {actions.map((action) => (
              <Menu.Item
                key={action.label}
                className={
                  action.danger ? "menu-item destructive" : "menu-item"
                }
                onClick={() => {
                  setOpen(false);
                  // Dialog se otevře až po návratu fokusu na trvalý spouštěč.
                  setTimeout(() => {
                    trigger.current?.focus();
                    if (action.href) window.location.assign(action.href);
                    else action.onClick?.();
                  }, 0);
                }}
              >
                {action.label}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
