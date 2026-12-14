export const VIDEO_PET_FONT_FAMILIES = {
  candy: '"ShangshouSoftCandy","Yuanti SC","YouYuan","幼圆","Comic Sans MS","PingFang SC","Microsoft YaHei",sans-serif',
  yahei: '"Microsoft YaHei","PingFang SC",sans-serif',
  youyuan: '"YouYuan","Yuanti SC",sans-serif',
  kaiti: '"KaiTi","STKaiti",serif',
  simsun: '"SimSun","Songti SC",serif',
  comic: '"Comic Sans MS","Comic Sans",cursive',
  system: 'system-ui,sans-serif'
} as const
export interface VideoPetFont {
  family: keyof typeof VIDEO_PET_FONT_FAMILIES
  size: number
  followPet: boolean
}
export const DEFAULT_VIDEO_PET_FONT: VideoPetFont = { family: 'candy', size: 21, followPet: true }
export function normalizeVideoPetFont(value: unknown, fallback = DEFAULT_VIDEO_PET_FONT): VideoPetFont {
  const font = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    family:
      typeof font.family === 'string' && Object.hasOwn(VIDEO_PET_FONT_FAMILIES, font.family)
        ? (font.family as VideoPetFont['family'])
        : fallback.family,
    size:
      typeof font.size === 'number' && Number.isFinite(font.size)
        ? Math.min(200, Math.max(4, font.size))
        : fallback.size,
    followPet: typeof font.followPet === 'boolean' ? font.followPet : fallback.followPet
  }
}
/** dsh-pet sizes are calibrated to a 462px video stage and a 21px font setting. */
export function videoPetFontPixels(value: unknown, stageWidth: number) {
  const font = normalizeVideoPetFont(value)
  const width = font.followPet && Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 462
  return { bubble: (0.0455 * width * font.size) / 21, tip: (0.026 * width * font.size) / 21 }
}
