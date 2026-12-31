import { Menu, MenuItem, MenuList, MenuPopover } from "@fluentui/react-components";
import { useEffect, useMemo } from "react";
import { useReturnFocus } from "../useReturnFocus";

export interface ContextMenuItem {
  readonly label: string;
  readonly danger?: boolean;
  readonly onSelect: () => void;
}

interface Props {
  /** Where the right-click happened, in window coordinates. */
  readonly x: number;
  readonly y: number;
  readonly items: readonly ContextMenuItem[];
  readonly onClose: () => void;
}

/** A small right-click menu. A click elsewhere, Escape, or choosing an item closes it. */
export function ContextMenu({ x, y, items, onClose }: Props) {
  useReturnFocus();
  useEffect(() => {
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  const target = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0) }), [x, y]);
  return (
    <Menu
      open
      positioning={{ target, position: "below", align: "start" }}
      onOpenChange={(_event, data) => {
        if (!data.open) onClose();
      }}
    >
      <MenuPopover className="app-menu">
        <MenuList>
          {items.map((item) => (
            <MenuItem key={item.label} className={item.danger === true ? "menu-danger" : ""} onClick={item.onSelect}>
              {item.label}
            </MenuItem>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
