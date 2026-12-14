import {
  VIDEO_PET_MAX_WIDTH,
  VIDEO_PET_MIN_WIDTH,
  type VideoPetPoint,
  type VideoPetRect,
  type VideoPetSettings
} from './video-pet-types'

export function videoPetFrame(settings: VideoPetSettings, viewport?: { width: number; bodyWidthRatio: number }) {
  const requested = Math.max(VIDEO_PET_MIN_WIDTH, Math.min(VIDEO_PET_MAX_WIDTH, settings.width))

  const limit =
    viewport && viewport.width > 0
      ? (viewport.width * settings.widthPercent) / (100 * viewport.bodyWidthRatio)
      : requested

  const width = Math.max(1, Math.round(Math.min(requested, limit)))

  return { width, height: Math.round((width * 9) / 16) }
}

export function videoPetHome(
  settings: VideoPetSettings,
  area: VideoPetRect,
  frame = videoPetFrame(settings)
): VideoPetRect {
  const right = settings.corner.endsWith('right')
  const bottom = settings.corner.startsWith('bottom')
  const marginX = Math.max(0, Math.min(settings.marginX, area.width - frame.width))
  const marginY = Math.max(0, Math.min(settings.marginY, area.height - frame.height))

  return {
    ...frame,
    x: area.x + (right ? Math.max(0, area.width - frame.width - marginX) : marginX),
    y: area.y + (bottom ? Math.max(0, area.height - frame.height - marginY) : marginY)
  }
}

export function videoPetIntersects(rect: VideoPetRect, area: VideoPetRect): boolean {
  return (
    rect.x < area.x + area.width &&
    rect.y < area.y + area.height &&
    rect.x + rect.width > area.x &&
    rect.y + rect.height > area.y
  )
}

export interface VideoPetDrag {
  start: VideoPetPoint
  origin: VideoPetRect
  overshoot: VideoPetPoint
}

function containsPoint(area: VideoPetRect, point: VideoPetPoint): boolean {
  return point.x >= area.x && point.y >= area.y && point.x < area.x + area.width && point.y < area.y + area.height
}

// Windows stops the cursor at the physical edge. While the user holds a drag
// there, keep moving the pet in that direction until the whole frame is out.
// A neighbouring display permits normal movement instead of edge continuation.
export function videoPetDragBounds(
  drag: VideoPetDrag,
  cursor: VideoPetPoint,
  displays: readonly VideoPetRect[],
  elapsedMs: number
): VideoPetRect {
  const { origin, start, overshoot } = drag
  const area = displays.find(bounds => containsPoint(bounds, cursor))
  const distance = Math.max(0, Math.min(50, elapsedMs)) * 0.9

  if (area) {
    const edgeX = cursor.x <= area.x ? -1 : cursor.x >= area.x + area.width - 1 ? 1 : 0
    const edgeY = cursor.y <= area.y ? -1 : cursor.y >= area.y + area.height - 1 ? 1 : 0
    const neighbourX = displays.some(bounds => containsPoint(bounds, { x: cursor.x + edgeX, y: cursor.y }))
    const neighbourY = displays.some(bounds => containsPoint(bounds, { x: cursor.x, y: cursor.y + edgeY }))
    const driftX = edgeX && !neighbourX ? edgeX * distance : 0
    const driftY = edgeY && !neighbourY ? edgeY * distance : 0
    overshoot.x = Math.max(-origin.width - 32, Math.min(origin.width + 32, overshoot.x + driftX))
    overshoot.y = Math.max(-origin.height - 32, Math.min(origin.height + 32, overshoot.y + driftY))
  }

  return {
    ...origin,
    x: Math.round(origin.x + cursor.x - start.x + overshoot.x),
    y: Math.round(origin.y + cursor.y - start.y + overshoot.y)
  }
}

export function recoverVideoPetEdgeDrag(
  drag: VideoPetDrag,
  cursor: VideoPetPoint,
  displays: readonly VideoPetRect[]
): VideoPetPoint | undefined {
  const area = displays.find(display => containsPoint(display, cursor))

  if (!area) {
    return undefined
  }

  const { origin, start } = drag

  const edgeX =
    cursor.x <= area.x && start.x - cursor.x > 8
      ? -1
      : cursor.x >= area.x + area.width - 1 && cursor.x - start.x > 8
        ? 1
        : 0

  const edgeY =
    cursor.y <= area.y && start.y - cursor.y > 8
      ? -1
      : cursor.y >= area.y + area.height - 1 && cursor.y - start.y > 8
        ? 1
        : 0

  const leavesX = edgeX && !displays.some(display => containsPoint(display, { x: cursor.x + edgeX, y: cursor.y }))
  const leavesY = edgeY && !displays.some(display => containsPoint(display, { x: cursor.x, y: cursor.y + edgeY }))

  if (leavesX) {
    const x =
      edgeX < 0
        ? Math.min(...displays.map(display => display.x)) - origin.width - 24
        : Math.max(...displays.map(display => display.x + display.width)) + 24

    return { x, y: origin.y + cursor.y - start.y }
  }

  if (leavesY) {
    const y =
      edgeY < 0
        ? Math.min(...displays.map(display => display.y)) - origin.height - 24
        : Math.max(...displays.map(display => display.y + display.height)) + 24

    return { x: origin.x + cursor.x - start.x, y }
  }

  return undefined
}
