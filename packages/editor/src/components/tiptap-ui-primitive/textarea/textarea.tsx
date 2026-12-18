import { cn } from "@lateral/editor/lib/tiptap-utils"
import "@lateral/editor/components/tiptap-ui-primitive/textarea/textarea.css"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="tiptap-textarea"
      className={cn("tiptap-textarea", className)}
      {...props}
    />
  )
}

export { Textarea }
