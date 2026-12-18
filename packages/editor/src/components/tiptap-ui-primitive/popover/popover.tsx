import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { cn } from "@lateral/editor/lib/tiptap-utils"
import "@lateral/editor/components/tiptap-ui-primitive/popover/popover.css"

function Popover(props: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root {...props} />
}

function PopoverTrigger(props: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger {...props} />
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  collisionPadding,
  ...props
}: Omit<PopoverPrimitive.Popup.Props, "className"> & {
  className?: string
} & Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "sideOffset" | "collisionPadding"
  >) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        className="tiptap-popover-positioner"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
      >
        <PopoverPrimitive.Popup
          className={cn("tiptap-popover", className)}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

export { Popover, PopoverTrigger, PopoverContent }
