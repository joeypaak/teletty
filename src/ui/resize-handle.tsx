import { useRenderer } from "@opentui/solid"
import { createSignal, onCleanup } from "solid-js"
import { thinLine } from "./borders"
import { useTheme } from "./theme"

/**
 * One-column drag handle between the chat list and the chat.
 * Drag to resize; the parent decides limits and when to persist.
 */
export function ResizeHandle(props: { onResize: (x: number) => void; onDone: (x: number) => void }) {
  const theme = useTheme()
  const renderer = useRenderer()
  const [active, setActive] = createSignal(false)
  const [hover, setHover] = createSignal(false)

  // A fast drag can deliver several positions before the next paint. Reflow
  // both panes once, using the newest position, and never delay the release.
  let frame: number | undefined
  let latest = 0
  const cancelFrame = () => {
    if (frame !== undefined) renderer.cancelAnimationFrame(frame)
    frame = undefined
  }
  onCleanup(cancelFrame)

  const drag = (x: number) => {
    if (!active()) return
    latest = x
    if (frame !== undefined) return
    frame = renderer.requestAnimationFrame(() => {
      frame = undefined
      props.onResize(latest)
    })
  }

  const finish = (e: { x: number }) => {
    if (!active()) return
    cancelFrame()
    setActive(false)
    renderer.setMousePointer("default")
    props.onDone(e.x)
  }

  return (
    <box
      width={1}
      height="100%"
      flexShrink={0}
      // Invisible until hovered; then a thin dim line, a little brighter while dragging.
      // (Toggling `border` itself changes the box's width, so the line is always there, just bg-colored when idle.)
      border={["left"]}
      customBorderChars={thinLine}
      borderColor={active() ? theme().muted : hover() ? theme().faint : theme().bg}
      onMouseOver={() => {
        setHover(true)
        renderer.setMousePointer("col-resize")
      }}
      onMouseOut={() => {
        setHover(false)
        if (!active()) renderer.setMousePointer("default")
      }}
      onMouseDown={(e) => {
        e.stopPropagation()
        setActive(true)
      }}
      onMouseDrag={(e) => drag(e.x)}
      onMouseDragEnd={finish}
      onMouseUp={finish}
    />
  )
}