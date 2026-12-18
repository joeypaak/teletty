import type { BorderCharacters } from "@opentui/core"

const blank: BorderCharacters = {
  topLeft: " ",
  topRight: " ",
  bottomLeft: " ",
  bottomRight: " ",
  horizontal: " ",
  vertical: " ",
  topT: " ",
  bottomT: " ",
  leftT: " ",
  rightT: " ",
  cross: " ",
}

/** A thick vertical accent bar. Use with `border={["left"]}` (or left and right). */
export const barBorder: BorderCharacters = { ...blank, vertical: "┃", topLeft: "┃", bottomLeft: "┃", topRight: "┃", bottomRight: "┃" }