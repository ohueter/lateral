import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { cn } from "@lateral/editor/lib/tiptap-utils"

import "@lateral/editor/components/tiptap-ui-primitive/tooltip/tooltip.css"

function Tooltip(props: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root {...props} />
}

/**
 * The button the tooltip belongs to. `disabled` disables the button itself;
 * on Base UI's own trigger it would only switch off the tooltip.
 */
function TooltipTrigger({
  delay,
  closeDelay,
  ...props
}: React.ComponentProps<"button"> &
  Pick<TooltipPrimitive.Trigger.Props, "delay" | "closeDelay">) {
  return (
    <TooltipPrimitive.Trigger
      delay={delay}
      closeDelay={closeDelay}
      render={<button {...props} />}
    />
  )
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 4,
  collisionPadding = 4,
  ...props
}: Omit<TooltipPrimitive.Popup.Props, "className"> & {
  className?: string
} & Pick<
    TooltipPrimitive.Positioner.Props,
    "side" | "sideOffset" | "collisionPadding"
  >) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        className="tiptap-tooltip-positioner"
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
      >
        <TooltipPrimitive.Popup
          className={cn("tiptap-tooltip", className)}
          {...props}
        />
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent }
