import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { cn } from "@lateral/editor/lib/tiptap-utils"

import "@lateral/editor/components/tiptap-ui-primitive/dropdown-menu/dropdown-menu.css"

function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root {...props} />
}

function DropdownMenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return (
    <MenuPrimitive.Trigger
      data-slot="tiptap-dropdown-menu-trigger"
      {...props}
    />
  )
}

function DropdownMenuContent({
  className,
  align = "start",
  sideOffset = 4,
  ...props
}: Omit<MenuPrimitive.Popup.Props, "className"> & {
  className?: string
} & Pick<MenuPrimitive.Positioner.Props, "align" | "sideOffset">) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="tiptap-dropdown-menu-positioner"
        align={align}
        sideOffset={sideOffset}
      >
        {/* Choosing an item puts the cursor back into the editor, so closing
            must not move the focus to the trigger. */}
        <MenuPrimitive.Popup
          data-slot="tiptap-dropdown-menu-content"
          className={cn("tiptap-dropdown-menu-content", className)}
          finalFocus={false}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuGroup({
  className,
  ...props
}: Omit<MenuPrimitive.Group.Props, "className"> & { className?: string }) {
  return (
    <MenuPrimitive.Group
      data-slot="tiptap-dropdown-menu-group"
      className={cn("tiptap-dropdown-menu-group", className)}
      {...props}
    />
  )
}

/**
 * One entry of the menu. The entries are the toolbar's own buttons, passed in
 * as `render`; for anything that is not a button, set `nativeButton={false}`.
 */
function DropdownMenuItem({
  className,
  nativeButton = true,
  ...props
}: Omit<MenuPrimitive.Item.Props, "className"> & { className?: string }) {
  return (
    <MenuPrimitive.Item
      data-slot="tiptap-dropdown-menu-item"
      className={cn("tiptap-dropdown-menu-item", className)}
      nativeButton={nativeButton}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
}
