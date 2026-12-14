export interface VideoPetPose {
  x: number
  y: number
  facing: 'left' | 'right'
}
export function videoPetPose(value: unknown): VideoPetPose | null {
  if (!value || typeof value !== 'object') return null
  const { x, y, facing } = value as Record<string, unknown>
  return typeof x === 'number' &&
    Number.isFinite(x) &&
    typeof y === 'number' &&
    Number.isFinite(y) &&
    (facing === 'left' || facing === 'right')
    ? { x, y, facing }
    : null
}
export class VideoPetPoses {
  private readonly values = new Map<string, VideoPetPose & { updatedAt: number }>()
  set(id: string, pose: VideoPetPose) {
    const previous = this.values.get(id)
    if (!previous || previous.x !== pose.x || previous.y !== pose.y || previous.facing !== pose.facing)
      this.values.set(id, { ...pose, updatedAt: Date.now() })
  }
  get(id: string) {
    const value = this.values.get(id)
    return value ? { ...value } : undefined
  }
  remove(id: string) {
    this.values.delete(id)
  }
  clear() {
    this.values.clear()
  }
}
