import type { Editor } from "@tiptap/react"
import { useEffect, useRef } from "react"
import { MINIMAP } from "@lateral/config/editor"
import { centerColumn, coverOf, nearestColumn, scrollBoth, upDownScroller } from "@lateral/editor/extensions/scroll"
import { mapScale, type Scale, scrollFor, stepsAlong } from "@lateral/editor/ui/map-math"
import { subscribeToTheme } from "@lateral/editor/ui/theme"

const {
  max: MAX,
  minHeight: MIN_HEIGHT,
  dragStart: PULL_START,
  narrowMargin: NARROW_MARGIN,
  narrowFrameGrow: NARROW_FRAME_GROW,
  slow: SLOW,
  pause: PAUSE,
} = MINIMAP

interface MinimapProps {
  editor: Editor | null
  /** The canvas: the element that scrolls. */
  scroller: HTMLElement | null
  /**
   * Shown as a narrow strip: only the column in the middle of the window.
   * Dragging up or down pulls the view along; a tap calls onOpen.
   */
  collapsed?: boolean
  /** Asks for the full map (and list of columns). */
  onOpen?: () => void
}

/**
 * A small picture of the whole canvas in the corner of the window.
 *
 * It shows every column with its headings and text as bars, and a frame for
 * the part that is on screen. Clicking or dragging in it moves the view.
 *
 * The picture is drawn on a canvas element from the positions the browser
 * has already worked out, so it needs no second copy of the document.
 *
 * Narrow (`collapsed`), it shows only the column in the middle of the
 * window, squeezed sideways until it fits into the narrow strip; up and down
 * it stays as it is. The frame goes round that column and shows how far down
 * the view is. While the canvas scrolls to another column, that one slides
 * in as the other slides out. It looks the same however wide the window is.
 * There a press does not jump: dragging up or down moves the view by as much as the
 * pointer moves, as if pulling the frame, and a tap asks for the full map.
 * Sideways it does not move: the slice shows one column, and the columns
 * are swiped through on the canvas itself.
 */
export function Minimap({ editor, scroller, collapsed = false, onOpen }: MinimapProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const windowRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const pictureRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  // For the handlers, which are set up once.
  const collapsedRef = useRef(collapsed)
  const onOpenRef = useRef(onOpen)
  const drawRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    collapsedRef.current = collapsed
    onOpenRef.current = onOpen
  })
  useEffect(() => drawRef.current?.(), [collapsed])

  useEffect(() => {
    const root = rootRef.current
    const slice = windowRef.current
    const strip = stripRef.current
    const picture = pictureRef.current
    const frame = frameRef.current
    if (!editor || !scroller || !root || !slice || !strip || !picture || !frame) return

    let scale: Scale = { x: 0, y: 0 }
    let request = 0
    // Narrow: every column gets a slot as wide as the slice, side by side,
    // and where the middle of each column is on the canvas. Null when wide.
    let slots: { width: number; middles: number[] } | null = null

    const columns = () => editor.view.dom.querySelectorAll(":scope > .lateral-column")

    const contentSize = () => ({ width: scroller.scrollWidth, height: upDownScroller(scroller).scrollHeight - coverOf(scroller) })
    const viewportSize = () => ({ width: scroller.clientWidth, height: scroller.clientHeight - coverOf(scroller) })

    const placeFrame = () => {
      const viewport = viewportSize()
      const top = upDownScroller(scroller).scrollTop * scale.y
      if (collapsedRef.current && slots) {
        // The slots slide along as the canvas scrolls sideways, so a column
        // slides in while the one before slides out; the frame stands still
        // round the slot in the middle, reaching out into the padding.
        const along = stepsAlong(slots.middles, scroller.scrollLeft + viewport.width / 2)
        strip.style.transform = `translateX(${-along * slots.width}px)`
        frame.style.transform = `translate(${NARROW_MARGIN - NARROW_FRAME_GROW}px, ${top}px)`
        frame.style.width = `${slots.width - 2 * NARROW_MARGIN + 2 * NARROW_FRAME_GROW}px`
      } else {
        strip.style.transform = ""
        frame.style.transform = `translate(${scroller.scrollLeft * scale.x}px, ${top}px)`
        frame.style.width = `${viewport.width * scale.x}px`
      }
      frame.style.height = `${viewport.height * scale.y}px`
    }

    // How wide the narrow strip's slice is. From the stylesheet's numbers,
    // not from the slice itself, which is still changing while it opens or
    // closes. The custom property does not animate; padding and border do
    // not change.
    const narrowWidth = () => {
      const style = getComputedStyle(root)
      const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
      return (
        px("--lateral-corner-width") -
        px("padding-left") -
        px("padding-right") -
        px("border-left-width") -
        px("border-right-width")
      )
    }

    // How long the last drawing took, in ms.
    let took = 0
    const draw = () => {
      const started = performance.now()
      const content = contentSize()
      scale = mapScale(content, MAX, MIN_HEIGHT)
      // Where the canvas's top left corner is on screen right now.
      const bounds = scroller.getBoundingClientRect()
      const originX = bounds.left - scroller.scrollLeft
      const originY = bounds.top + coverOf(scroller) - upDownScroller(scroller).scrollTop
      const all = Array.from(columns())
      const rects = all.map((column) => column.getBoundingClientRect())

      const slot = narrowWidth()
      slots =
        collapsedRef.current && slot > 2 * NARROW_MARGIN && all.length > 0
          ? { width: slot, middles: rects.map((rect) => rect.left - originX + rect.width / 2) }
          : null
      const width = Math.max(1, Math.round(slots ? all.length * slots.width : content.width * scale.x))
      const height = Math.max(1, Math.round(content.height * scale.y))
      const sharp = window.devicePixelRatio || 1
      picture.width = width * sharp
      picture.height = height * sharp
      picture.style.width = `${width}px`
      picture.style.height = `${height}px`

      const context = picture.getContext("2d")
      if (!context || scale.x === 0) return
      const style = getComputedStyle(root)
      const color = (name: string) => style.getPropertyValue(name).trim()
      // Read once, not for every block.
      const colors = { column: color("--map-column"), heading: color("--map-heading"), text: color("--map-text") }

      all.forEach((column, index) => {
        const rect = rects[index]
        const x = rect.left - originX
        const y = rect.top - originY
        // Narrow, each column is squeezed into its own slot.
        const scaleX = slots ? (slots.width - 2 * NARROW_MARGIN) / rect.width : scale.x
        if (!Number.isFinite(scaleX) || scaleX <= 0) return
        const shift = slots ? index * slots.width + NARROW_MARGIN - x * scaleX : 0
        // From here on, drawing uses the canvas's own measurements.
        context.setTransform(sharp * scaleX, 0, 0, sharp * scale.y, sharp * shift, 0)
        // One pixel of the map, in the canvas's measurements. The two differ
        // when the map is stretched upwards.
        const pixel = { x: 1 / scaleX, y: 1 / scale.y }

        context.fillStyle = colors.column
        context.beginPath()
        context.roundRect(x, y, rect.width, rect.height, { x: 3 * pixel.x, y: 3 * pixel.y })
        context.fill()

        const body = column.querySelector(":scope > .lateral-column-body")
        if (!body) return
        const inset = 3 * pixel.x
        const inner = rect.width - 2 * inset
        for (const block of body.children) {
          const blockRect = block.getBoundingClientRect()
          if (blockRect.height === 0) continue
          const isHeading = /^H[1-6]$/.test(block.tagName)
          context.fillStyle = isHeading ? colors.heading : colors.text
          context.fillRect(
            x + inset,
            blockRect.top - originY,
            isHeading ? inner * 0.6 : inner,
            // Leave a gap between blocks, but never draw less than a hairline.
            Math.max(isHeading ? 2 * pixel.y : pixel.y, blockRect.height - 2 * pixel.y),
          )
        }
      })
      placeFrame()
      took = performance.now() - started
    }

    drawRef.current = draw

    const drawSoon = () => {
      cancelAnimationFrame(request)
      request = requestAnimationFrame(draw)
    }

    // After an edit: with the next frame, or in a long document, whose map
    // takes long to draw, after a pause in typing.
    let pause: number | undefined
    const drawAfterEdit = () => {
      if (took < SLOW) return drawSoon()
      window.clearTimeout(pause)
      pause = window.setTimeout(drawSoon, PAUSE)
    }

    // Moves the view so that the point under the pointer is in the middle.
    const jump = (event: PointerEvent) => {
      const rect = picture.getBoundingClientRect()
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      scrollBoth(scroller, scrollFor(point, scale, viewportSize(), contentSize()), "instant")
    }

    // A press on the narrow map: where it started, and whether it has moved
    // far enough to be a drag. Null on the full map, where a press jumps.
    let pull: { x: number; y: number; top: number; moved: boolean } | null = null

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      root.setPointerCapture(event.pointerId)
      if (collapsedRef.current) {
        pull = {
          x: event.clientX,
          y: event.clientY,
          top: upDownScroller(scroller).scrollTop,
          moved: false,
        }
        return
      }
      pull = null
      // Snapping to columns would pull against the pointer.
      scroller.classList.add("is-panning")
      jump(event)
    }
    const onMove = (event: PointerEvent) => {
      if (!root.hasPointerCapture(event.pointerId)) return
      if (!pull) {
        jump(event)
        return
      }
      const dx = event.clientX - pull.x
      const dy = event.clientY - pull.y
      if (!pull.moved) {
        if (Math.hypot(dx, dy) < PULL_START) return
        pull.moved = true
        scroller.classList.add("is-panning")
      }
      if (scale.x <= 0 || scale.y <= 0) return
      upDownScroller(scroller).scrollTo({ top: pull.top + dy / scale.y, behavior: "instant" })
    }
    const onEnd = (event: PointerEvent) => {
      if (!root.hasPointerCapture(event.pointerId)) return
      root.releasePointerCapture(event.pointerId)
      const tapped = pull !== null && !pull.moved
      pull = null
      if (tapped) {
        if (event.type === "pointerup") onOpenRef.current?.()
        return
      }
      scroller.classList.remove("is-panning")
      // Settle on the column that is closest to the middle.
      const closest = nearestColumn(scroller, columns())
      if (closest) centerColumn(scroller, closest)
    }

    const sizes = new ResizeObserver(drawAfterEdit)
    sizes.observe(scroller)
    sizes.observe(editor.view.dom)
    // The slice gets wider or narrower when the map opens or closes.
    const slices = new ResizeObserver(placeFrame)
    slices.observe(slice)
    editor.on("update", drawAfterEdit)
    // On a touch screen the row inside scrolls up and down, which the canvas
    // only hears of while the event is on its way there.
    scroller.addEventListener("scroll", placeFrame, { passive: true, capture: true })
    root.addEventListener("pointerdown", onDown)
    root.addEventListener("pointermove", onMove)
    root.addEventListener("pointerup", onEnd)
    root.addEventListener("pointercancel", onEnd)
    const stopTheme = subscribeToTheme(drawSoon)
    drawSoon()

    return () => {
      cancelAnimationFrame(request)
      window.clearTimeout(pause)
      sizes.disconnect()
      slices.disconnect()
      drawRef.current = null
      editor.off("update", drawAfterEdit)
      scroller.removeEventListener("scroll", placeFrame, { capture: true })
      root.removeEventListener("pointerdown", onDown)
      root.removeEventListener("pointermove", onMove)
      root.removeEventListener("pointerup", onEnd)
      root.removeEventListener("pointercancel", onEnd)
      scroller.classList.remove("is-panning")
      stopTheme()
    }
  }, [editor, scroller])

  return (
    <div
      ref={rootRef}
      className="lateral-minimap"
      role="img"
      aria-label={
        collapsed
          ? "Map of the document. Click to open it, drag to move around."
          : "Map of the document. Click to jump to a place."
      }
      title={collapsed ? "Click to open, drag to move around" : "Click or drag to move around"}
    >
      <div ref={windowRef} className="lateral-minimap-inner">
        <div className="lateral-minimap-clip">
          <div ref={stripRef} className="lateral-minimap-strip">
            <canvas ref={pictureRef} />
          </div>
        </div>
        <div ref={frameRef} className="lateral-minimap-frame" />
      </div>
    </div>
  )
}
