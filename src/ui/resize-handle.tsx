import { useRenderer } from "@opentui/solid"
import { createSignal } from "solid-js"
import { useTheme } from "./theme"

/**
 * One-column drag handle between the chat list and the chat.
 * Drag to resize; the parent decides limits and when to persist.
 */
export function ResizeHandle(props: { onResize: (x: number) => void; onDone: () => void }) {
  const theme = useTheme()
  const renderer = useRenderer()
  const [active, setActive] = createSignal(false)
  const [hover, setHover] = createSignal(false)

  return (
    <box
      width={1}
      height="100%"
      flexShrink={0}
      // Invisible until hovered (or dragged), so it doesn't draw a line through the layout.
      backgroundColor={active() || hover() ? theme().accent : undefined}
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
      onMouseDrag={(e) => props.onResize(e.x)}
      onMouseDragEnd={() => {
        setActive(false)
        renderer.setMousePointer("default")
        props.onDone()
      }}
      onMouseUp={() => {
        if (active()) {
          setActive(false)
          props.onDone()
        }
      }}
    />
  )
}