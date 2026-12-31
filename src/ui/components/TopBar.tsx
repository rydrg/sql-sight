import { Menu, MenuDivider, MenuItem, MenuItemCheckbox, MenuList, MenuPopover, MenuTrigger } from "@fluentui/react-components";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { isDialogOpen } from "../useReturnFocus";
import { accessKeys, splitLabel } from "../logic/accessKeys";
import { AppMark } from "./Icons";

export interface MenuItemInfo {
  readonly label: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  /** For on/off items: shows a check mark while it is on. */
  readonly checked?: boolean;
  /** Draws a line above this item. */
  readonly startsGroup?: boolean;
  readonly onSelect: () => void;
}

export interface MenuGroup {
  readonly label: string;
  readonly items: readonly MenuItemInfo[];
}

interface Props {
  readonly menus: readonly MenuGroup[];
  /** The text after "SQL Sight —": the open file, or the name of the view. */
  readonly title: string;
  /** Called when a menu closes, so the keyboard focus can go back to the editor. */
  readonly onMenuClosed: () => void;
}

/** The title bar and the menu bar in one: mark and menus on the left, the title in the middle. Windows draws its own window buttons at the far right. */
export function TopBar({ menus, title, onMenuClosed }: Props) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const bar = useRef<HTMLElement>(null);
  const labels = menus.map((m) => m.label);
  // The letters are underlined after Alt, as in other Windows programs.
  const [showKeys, setShowKeys] = useState(false);
  const menuKeys = useMemo(() => accessKeys(menus.map((m) => m.label)), [menus]);
  const latest = useRef({ openMenu, labels, menuKeys, onMenuClosed });
  latest.current = { openMenu, labels, menuKeys, onMenuClosed };

  useEffect(() => {
    // Alt goes to the menu bar when it is pressed and released with no other key between.
    let altAlone = false;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isDialogOpen()) return;
      const wasAlone = altAlone;
      altAlone = event.key === "Alt" && !event.ctrlKey && (!event.repeat || altAlone);
      if (altAlone && !wasAlone) setShowKeys(true);
      const now = latest.current;
      // Alt with a letter opens a menu directly. AltGr, which types characters, also reports Ctrl.
      if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || now.openMenu !== null) return;
      const at = now.menuKeys.indexOf(event.key.toLowerCase());
      const label = at < 0 ? undefined : now.labels[at];
      if (label === undefined) return;
      event.preventDefault();
      setShowKeys(true);
      setOpenMenu(label);
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== "Alt") return;
      const now = latest.current;
      if (!altAlone || isDialogOpen()) {
        if (now.openMenu === null && bar.current?.contains(document.activeElement) !== true) setShowKeys(false);
        return;
      }
      altAlone = false;
      event.preventDefault();
      if (now.openMenu === null && bar.current?.contains(document.activeElement) !== true) {
        bar.current?.querySelector<HTMLButtonElement>(".menu-button")?.focus();
        return;
      }
      setOpenMenu(null);
      setShowKeys(false);
      now.onMenuClosed();
    };
    const onLeave = (): void => {
      altAlone = false;
      setShowKeys(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onLeave);
    window.addEventListener("mousedown", onLeave);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("mousedown", onLeave);
    };
  }, []);

  /** Left and Right go to the menu beside this one. Fluent has no menu bar, only single menus. */
  const onBarKey = (event: ReactKeyboardEvent): void => {
    if (openMenu === null && event.key === "Escape") {
      event.preventDefault();
      setShowKeys(false);
      onMenuClosed();
      return;
    }
    // On the bar, with no menu open: a letter opens its menu.
    if (openMenu === null && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const at = menuKeys.indexOf(event.key.toLowerCase());
      if (at >= 0) {
        event.preventDefault();
        setOpenMenu(labels[at] ?? null);
        return;
      }
    }
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const buttons = [...(bar.current?.querySelectorAll<HTMLButtonElement>(".menu-button") ?? [])];
    const at = openMenu === null ? buttons.findIndex((b) => b === document.activeElement) : labels.indexOf(openMenu);
    if (at < 0) return;
    const next = (at + (event.key === "ArrowRight" ? 1 : labels.length - 1)) % labels.length;
    event.preventDefault();
    if (openMenu === null) buttons[next]?.focus();
    else setOpenMenu(labels[next] ?? null);
  };

  /** In an open menu: a letter does its command. */
  const onMenuKey = (event: ReactKeyboardEvent<HTMLElement>, keys: readonly (string | null)[]): void => {
    if (event.ctrlKey || event.metaKey || event.key.length !== 1) return;
    const at = keys.indexOf(event.key.toLowerCase());
    if (at < 0) return;
    // Fluent would only move the focus to a command with this first letter.
    event.preventDefault();
    event.stopPropagation();
    const item = event.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]")[at];
    if (item?.getAttribute("aria-disabled") !== "true") item?.click();
  };
  const named = (label: string, letter: string | null) => {
    const [before, key, after] = splitLabel(label, letter);
    return (
      <span className={showKeys ? "show-keys" : ""}>
        {before}
        {key === "" ? null : <span className="access-key">{key}</span>}
        {after}
      </span>
    );
  };

  return (
    <header className="topbar" ref={bar}>
      <span className="app-mark">
        <AppMark />
      </span>
      <nav className="menubar" aria-label="Menu" onKeyDown={onBarKey}>
        {menus.map((menu, index) => {
          const itemKeys = accessKeys(menu.items.map((item) => item.label));
          return (
          <Menu
            key={menu.label}
            open={openMenu === menu.label}
            hasCheckmarks={menu.items.some((item) => item.checked !== undefined)}
            checkedValues={{ on: menu.items.flatMap((item) => (item.checked === true ? [item.label] : [])) }}
            onOpenChange={(event, data) => {
              if (data.open) {
                setOpenMenu(menu.label);
                return;
              }
              setOpenMenu((current) => (current === menu.label ? null : current));
              const escaped = "key" in event && event.key === "Escape";
              if (escaped || data.type === "menuItemClick") {
                setShowKeys(false);
                onMenuClosed();
              }
            }}
          >
            <MenuTrigger disableButtonEnhancement>
              <button
                type="button"
                aria-keyshortcuts={`Alt+${(menuKeys[index] ?? "").toUpperCase()}`}
                className={`menu-button${openMenu === menu.label ? " open" : ""}`}
                onMouseEnter={() => {
                  if (openMenu !== null) setOpenMenu(menu.label);
                }}
              >
                {named(menu.label, menuKeys[index] ?? null)}
              </button>
            </MenuTrigger>
            <MenuPopover className="app-menu" onKeyDownCapture={(event) => { onMenuKey(event, itemKeys); }}>
              <MenuList>
                {menu.items.map((item, at) => {
                  const shared = { disabled: item.disabled === true, onClick: item.onSelect, ...(item.shortcut === undefined ? {} : { secondaryContent: item.shortcut }) };
                  const command = item.checked === undefined ? (
                    <MenuItem {...shared}>
                      {named(item.label, itemKeys[at] ?? null)}
                    </MenuItem>
                  ) : (
                    <MenuItemCheckbox name="on" value={item.label} persistOnClick={false} {...shared}>
                      {named(item.label, itemKeys[at] ?? null)}
                    </MenuItemCheckbox>
                  );
                  return (
                    <Fragment key={item.label}>
                      {item.startsGroup === true ? <MenuDivider /> : null}
                      {command}
                    </Fragment>
                  );
                })}
              </MenuList>
            </MenuPopover>
          </Menu>
          );
        })}
      </nav>
      <span className="topbar-path" title={title}>
        SQL Sight — {title}
      </span>
    </header>
  );
}
