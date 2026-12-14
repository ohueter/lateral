import type { Editor } from "@tiptap/react"
import { useEffect, useRef } from "react"
import { centerColumn, nearestColumn } from "../editor/scroll"
import { mapScale, type Scale, scrollFor } from "./map-math"
import { subscribeToTheme } from "./theme"

const MAX = { width: 240, height: 160 }
/**
 * With many columns the map would get very flat. It is never flatter than
 * this. As that is also the most it can be, the map is always this tall.
 */
const MIN_HEIGHT = 160

interface MinimapProps {
  editor: Editor | null
  /** The canvas: the element that scrolls. */
  scroller: HTMLElement | null
}

/**
 * A small picture of the whole canvas in the corner of the window.
 *
 * It shows every column with its headings and text as bars, and a frame for
 * the part that is on screen. Clicking or dragging in it moves the view.
 *
 * The picture is drawn on a canvas element from the positions the browser
 * has already worked out, so it needs no second copy of the document.
 */
export function Minimap({ editor, scroller }: MinimapProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const pictureRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    const picture = pictureRef.current
    const frame = frameRef.current
    if (!editor || !scroller || !root || !picture || !frame) return

    let scale: Scale = { x: 0, y: 0 }
    let request = 0

    const contentSize = () => ({ width: scroller.scrollWidth, height: scroller.scrollHeight })
    const viewportSize = () => ({ width: scroller.clientWidth, height: scroller.clientHeight })

    const placeFrame = () => {
      const viewport = viewportSize()
      frame.style.transform = `translate(${scroller.scrollLeft * scale.x}px, ${scroller.scrollTop * scale.y}px)`
      frame.style.width = `${viewport.width * scale.x}px`
      frame.style.height = `${viewport.height * scale.y}px`
    }

    const draw = () => {
      const content = contentSize()
      scale = mapScale(content, MAX, MIN_HEIGHT)
      const width = Math.max(1, Math.round(content.width * scale.x))
      const height = Math.max(1, Math.round(content.height * scale.y))
      const sharp = window.devicePixelRatio || 1
      picture.width = width * sharp
      picture.height = height * sharp
      picture.style.width = `${width}px`
      picture.style.height = `${height}px`

      const context = picture.getContext("2d")
      if (!context || scale.x === 0) return
      const colors = getComputedStyle(root)
      const color = (name: string) => colors.getPropertyValue(name).trim()
      // From here on, drawing uses the canvas's own measurements.
      context.setTransform(sharp * scale.x, 0, 0, sharp * scale.y, 0, 0)

      // Where the canvas's top left corner is on screen right now.
      const bounds = scroller.getBoundingClientRect()
      const originX = bounds.left - scroller.scrollLeft
      const originY = bounds.top - scroller.scrollTop
      // One pixel of the map, in the canvas's measurements. The two differ
      // when the map is stretched upwards.
      const pixel = { x: 1 / scale.x, y: 1 / scale.y }

      for (const column of editor.view.dom.querySelectorAll(":scope > .lateral-column")) {
        const rect = column.getBoundingClientRect()
        const x = rect.left - originX
        const y = rect.top - originY
        context.fillStyle = color("--map-column")
        context.beginPath()
        context.roundRect(x, y, rect.width, rect.height, { x: 3 * pixel.x, y: 3 * pixel.y })
        context.fill()

        const body = column.querySelector(":scope > .lateral-column-body")
        if (!body) continue
        const inset = 3 * pixel.x
        const inner = rect.width - 2 * inset
        for (const block of body.children) {
          const blockRect = block.getBoundingClientRect()
          if (blockRect.height === 0) continue
          const isHeading = /^H[1-6]$/.test(block.tagName)
          context.fillStyle = color(isHeading ? "--map-heading" : "--map-text")
          context.fillRect(
            x + inset,
            blockRect.top - originY,
            isHeading ? inner * 0.6 : inner,
            // Leave a gap between blocks, but never draw less than a hairline.
            Math.max(isHeading ? 2 * pixel.y : pixel.y, blockRect.height - 2 * pixel.y),
          )
        }
      }
      placeFrame()
    }

    const drawSoon = () => {
      cancelAnimationFrame(request)
      request = requestAnimationFrame(draw)
    }

    // Moves the view so that the point under the pointer is in the middle.
    const jump = (event: PointerEvent) => {
      const rect = picture.getBoundingClientRect()
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      scroller.scrollTo({ ...scrollFor(point, scale, viewportSize(), contentSize()), behavior: "instant" })
    }

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      root.setPointerCapture(event.pointerId)
      // Snapping to columns would pull against the pointer.
      scroller.classList.add("is-panning")
      jump(event)
    }
    const onMove = (event: PointerEvent) => {
      if (root.hasPointerCapture(event.pointerId)) jump(event)
    }
    const onEnd = (event: PointerEvent) => {
      if (!root.hasPointerCapture(event.pointerId)) return
      root.releasePointerCapture(event.pointerId)
      scroller.classList.remove("is-panning")
      // Settle on the column that is closest to the middle.
      const closest = nearestColumn(
        scroller,
        editor.view.dom.querySelectorAll(":scope > .lateral-column"),
      )
      if (closest) centerColumn(scroller, closest)
    }

    const sizes = new ResizeObserver(drawSoon)
    sizes.observe(scroller)
    sizes.observe(editor.view.dom)
    editor.on("update", drawSoon)
    scroller.addEventListener("scroll", placeFrame, { passive: true })
    root.addEventListener("pointerdown", onDown)
    root.addEventListener("pointermove", onMove)
    root.addEventListener("pointerup", onEnd)
    root.addEventListener("pointercancel", onEnd)
    const stopTheme = subscribeToTheme(drawSoon)
    drawSoon()

    return () => {
      cancelAnimationFrame(request)
      sizes.disconnect()
      editor.off("update", drawSoon)
      scroller.removeEventListener("scroll", placeFrame)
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
      aria-label="Map of the document. Click to jump to a place."
      title="Click or drag to move around"
    >
      <div className="lateral-minimap-inner">
        <canvas ref={pictureRef} />
        <div ref={frameRef} className="lateral-minimap-frame" />
      </div>
    </div>
  )
}
