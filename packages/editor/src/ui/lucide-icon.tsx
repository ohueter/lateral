import { createElement, memo, type ComponentPropsWithoutRef } from "react"
import type { IconNode } from "lucide"

type SvgProps = ComponentPropsWithoutRef<"svg">

/**
 * A Lucide icon as a React component, drawn as Lucide draws it: lines two
 * units wide on a grid of 24, in the colour of the text. The toolbar's icons
 * and those of the boxes (see callout.ts) all come from Lucide this way.
 * `defaults` changes the drawing for one icon, as a thicker line for bold.
 */
export function lucideIcon(node: IconNode, name: string, defaults: SvgProps = {}) {
  const Icon = memo((props: SvgProps) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...defaults}
      {...props}
    >
      {node.map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
    </svg>
  ))
  Icon.displayName = name
  return Icon
}
