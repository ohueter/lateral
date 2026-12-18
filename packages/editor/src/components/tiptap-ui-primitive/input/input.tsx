import { cn } from "@lateral/editor/lib/tiptap-utils"
import "@lateral/editor/components/tiptap-ui-primitive/input/input.css"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="tiptap-input"
      className={cn("tiptap-input", className)}
      {...props}
    />
  )
}

export { Input }
