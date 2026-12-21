import { CALLOUT_TYPES, calloutIcon } from "@lateral/editor/extensions/callout"

/**
 * The list of box types that opens under a box's marker while the cursor
 * is in its type (`[!no|te]`), like the list of emoji. It shows every
 * type GitHub and Obsidian know, Obsidian's other names too, each with its
 * icon on its colour, always all of them. What is typed in front of the
 * cursor chooses the type it fits, and the list scrolls there.
 * ↑↓ choose, Enter or Tab take one, Escape closes it; a click takes one too.
 *
 * The marker is a field laid over the document (see markdown-marks.ts), not
 * text in it, so this works with that field rather than with Tiptap's
 * suggestions, which watch the document's text.
 */

/** Where the type is in a marker's text: from behind `[!` to `]` or a `|` (Obsidian's options). */
export function typeSpan(text: string): { from: number; to: number } | null {
  const match = /^\[!([^\]\s|\\]*)/.exec(text)
  return match ? { from: 2, to: 2 + match[1].length } : null
}

/** All types, in the order of `CALLOUT_TYPES`: GitHub's five first. */
const TYPES = CALLOUT_TYPES.map((kind) => kind.type)

/**
 * The type that fits what is typed: the first that starts with it, else
 * the first that has it elsewhere. Null for nothing typed or no fit.
 */
export function typeFor(query: string): string | null {
  const typed = query.toLowerCase()
  if (!typed) return null
  return TYPES.find((type) => type.startsWith(typed)) ?? TYPES.find((type) => type.includes(typed)) ?? null
}

/**
 * The marker with this type in place of the one in it. The type is written
 * the way the old one was: in capitals if it was, as GitHub writes them.
 * Returns the new text and where the cursor goes: behind the `]`.
 */
export function withType(text: string, type: string): { text: string; caret: number } | null {
  const span = typeSpan(text)
  if (!span) return null
  const old = text.slice(span.from, span.to)
  const name = old !== "" && old === old.toUpperCase() && old !== old.toLowerCase() ? type.toUpperCase() : type
  let rest = text.slice(span.to)
  // A marker typed only as far as its type gets its end.
  if (!rest.includes("]")) rest = `]${rest.trimStart()}`
  if (!rest.endsWith(" ")) rest += " "
  const next = `${text.slice(0, span.from)}${name}${rest}`
  const close = next.indexOf("]", span.from)
  // Behind the `]` and the fold sign, in front of the space.
  const caret = /[+-]/.test(next[close + 1] ?? "") ? close + 2 : close + 1
  return { text: next, caret }
}

/**
 * Watches the marker field and shows the list while its cursor is in a
 * box's type. `active` says whether the field is a box's marker now;
 * `take` puts the new marker text into the field and the box. Returns
 * what closes the list, for when the editor goes.
 */
export function attachTypeList(
  input: HTMLInputElement,
  active: () => boolean,
  take: (text: string, caret: number) => void,
): () => void {
  let element: HTMLElement | null = null
  const types = TYPES
  let chosen = 0
  let shownFor = ""
  // Closed with Escape: stays closed until the cursor or the text changes.
  let dismissed: string | null = null

  const close = () => {
    element?.remove()
    element = null
    shownFor = ""
    window.removeEventListener("scroll", place, true)
    window.removeEventListener("resize", place)
  }

  /** Under the field, or above it where there is no room below. */
  function place() {
    if (!element) return
    if (!input.isConnected) {
      close()
      return
    }
    const box = input.getBoundingClientRect()
    const height = element.offsetHeight
    const below = box.bottom + 4
    const top = below + height > window.innerHeight && box.top - 4 - height > 0 ? box.top - 4 - height : below
    element.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - element.offsetWidth - 4))}px`
    element.style.top = `${top}px`
  }

  const pick = (type: string) => {
    const next = withType(input.value, type)
    close()
    if (next) take(next.text, next.caret)
  }

  const draw = () => {
    if (!element) return
    const colours = getComputedStyle(input)
    element.replaceChildren(
      ...types.map((type, index) => {
        const like = CALLOUT_TYPES.find((kind) => kind.type === type)?.like
        const option = document.createElement("div")
        option.className = "lateral-emoji-option lateral-callout-type-option"
        option.id = `lateral-callout-type-${index}`
        option.setAttribute("role", "option")
        option.setAttribute("aria-selected", String(index === chosen))
        const swatch = document.createElement("span")
        swatch.className = "lateral-callout-type-swatch"
        // The colours are set on the editor, which the list is outside of.
        swatch.style.setProperty("--lateral-callout-color", colours.getPropertyValue(`--lateral-callout-${type}`))
        swatch.append(calloutIcon(type))
        const label = document.createElement("span")
        label.textContent = type
        option.append(swatch, label)
        if (like) {
          const same = document.createElement("span")
          same.className = "lateral-callout-type-like"
          same.textContent = `like ${like}`
          option.append(same)
        }
        // Keep the cursor in the field.
        option.addEventListener("mousedown", (event) => event.preventDefault())
        option.addEventListener("click", () => pick(type))
        return option
      }),
    )
    input.setAttribute("aria-activedescendant", `lateral-callout-type-${chosen}`)
    element.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" })
  }

  /** Opens, narrows or closes the list for where the cursor is now. */
  const update = () => {
    const caret = input.selectionStart ?? -1
    const span = active() && caret === input.selectionEnd ? typeSpan(input.value) : null
    if (!span || caret < span.from || caret > span.to || document.activeElement !== input) {
      close()
      input.removeAttribute("aria-activedescendant")
      return
    }
    const here = `${caret}:${input.value}`
    if (dismissed === here) return
    dismissed = null
    const query = input.value.slice(span.from, caret)
    if (element && query === shownFor) return
    // The type that fits what is typed, else the box's own type, else the first.
    const fit = typeFor(query) ?? input.value.slice(span.from, span.to).toLowerCase()
    chosen = Math.max(0, types.indexOf(fit))
    shownFor = query
    if (!element) {
      element = document.createElement("div")
      element.className = "lateral-emoji-picker lateral-callout-types"
      element.setAttribute("role", "listbox")
      element.setAttribute("aria-label", "Box types")
      element.style.position = "fixed"
      document.body.append(element)
      window.addEventListener("scroll", place, true)
      window.addEventListener("resize", place)
    }
    draw()
    place()
  }

  // Before the field's own keys: while the list is open, these are its.
  input.addEventListener("keydown", (event) => {
    if (!element || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
    const { key } = event
    if (key === "ArrowDown" || key === "ArrowUp") {
      chosen = (chosen + (key === "ArrowDown" ? 1 : -1) + types.length) % types.length
      draw()
    } else if ((key === "Enter" || key === "Tab") && !event.shiftKey) {
      pick(types[chosen])
    } else if (key === "Escape") {
      dismissed = `${input.selectionStart}:${input.value}`
      close()
    } else {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  })
  for (const name of ["input", "keyup", "click", "focus"]) input.addEventListener(name, update)
  // Typing into the field can redraw the box, which takes the focus away
  // for a moment. Only a focus that stays away closes the list.
  input.addEventListener("blur", () => requestAnimationFrame(update))
  return close
}
