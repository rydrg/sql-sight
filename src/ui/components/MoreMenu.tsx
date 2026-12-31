import { Menu, MenuItem, MenuItemCheckbox, MenuList, MenuPopover, MenuTrigger } from "@fluentui/react-components";

export interface MoreItem {
  readonly label: string;
  readonly shortcut?: string | undefined;
  readonly disabled?: boolean | undefined;
  /** For on/off commands: whether it is on now. */
  readonly checked?: boolean | undefined;
  readonly onSelect: () => void;
}

/** The commands of a toolbar that do not fit when there is little space. */
export function MoreMenu({ label, className, items }: { readonly label: string; readonly className: string; readonly items: readonly MoreItem[] }) {
  return (
    <Menu hasCheckmarks={items.some((item) => item.checked !== undefined)} checkedValues={{ on: items.flatMap((item) => (item.checked === true ? [item.label] : [])) }}>
      <MenuTrigger disableButtonEnhancement>
        <button type="button" className={className} aria-label={label}>
          More
        </button>
      </MenuTrigger>
      <MenuPopover className="app-menu">
        <MenuList>
          {items.map((item) => {
            const shared = { disabled: item.disabled === true, onClick: item.onSelect, ...(item.shortcut === undefined ? {} : { secondaryContent: item.shortcut }) };
            return item.checked === undefined ? (
              <MenuItem key={item.label} {...shared}>
                {item.label}
              </MenuItem>
            ) : (
              <MenuItemCheckbox key={item.label} name="on" value={item.label} persistOnClick={false} {...shared}>
                {item.label}
              </MenuItemCheckbox>
            );
          })}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
