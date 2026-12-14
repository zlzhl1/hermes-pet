import { useEffect } from 'react'
import { normalizeVideoPetFont, VIDEO_PET_FONT_FAMILIES, videoPetFontPixels } from '../../../electron/video-pet-font'
import type { VideoPet } from '../../../electron/video-pet-types'
export function useVideoPetFont(pet: VideoPet, stageWidth: number) {
  const settings = normalizeVideoPetFont(pet.settings.font)
  const resource = pet.resources?.find(item => item.name === 'font/上首软糖体.ttf')
  const family = resource ? 'HermesPetCandy_' + resource.id.replaceAll('-', '') : undefined
  useEffect(() => {
    if (!resource || !family || typeof FontFace === 'undefined') return
    let active = true
    const face = new FontFace(family, 'url("' + resource.url + '")')
    void face
      .load()
      .then(loaded => {
        if (active) document.fonts.add(loaded)
      })
      .catch(error => console.warn('Pet font could not load:', error))
    return () => {
      active = false
      document.fonts.delete(face)
    }
  }, [resource?.url, family])
  const stack = VIDEO_PET_FONT_FAMILIES[settings.family]
  return {
    fontFamily: settings.family === 'candy' && family ? '"' + family + '",' + stack : stack,
    fontSize: videoPetFontPixels(settings, stageWidth).bubble,
    lineHeight: 1.6
  }
}
