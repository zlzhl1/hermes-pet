import { closeSync, existsSync, lstatSync, openSync, readSync } from 'node:fs'
import path from 'node:path'

import { isVideoPetHeader, VideoPetLibrary } from './video-pet-library'

function playableHeader(file: string | undefined) {
  if (!file) {
    return false
  }

  try {
    if (!lstatSync(file).isFile()) {
      return false
    }
    const fd = openSync(file, 'r')

    try {
      const header = Buffer.alloc(65536)

      return isVideoPetHeader(header.subarray(0, readSync(fd, header, 0, header.length, 0)))
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
}

// Run before acquiring the instance lock. Keep the report free of names, paths,
// conversation text and provider settings, including on a malformed library.
export function checkVideoPetInstallation(userData: string, dist: string, profile: string) {
  const files = ['index.html', 'electron-preload.js'].filter(file => !existsSync(path.join(dist, file)))
  const issues: string[] = []

  if (files.length) {
    issues.push('renderer-unavailable')
  }
  const videos = new Map<string, boolean>()

  let pets = 0,
    desktop = 0

  try {
    const library = new VideoPetLibrary(path.join(userData, 'video-pets'))
    const snapshot = library.snapshot(JSON.stringify(['local', profile]))
    pets = snapshot.pets.length

    for (const pet of snapshot.pets) {
      if (pet.settings.placement === 'desktop' || pet.settings.placement === 'both') {
        desktop++
      }

      if (!pet.cues.idle?.some(name => pet.clips.some(clip => clip.name === name))) {
        issues.push('missing-idle')
      }

      for (const clip of pet.clips) {
        if (!videos.has(clip.id)) {
          videos.set(clip.id, playableHeader(library.mediaFile(new URL(clip.url))))
        }
      }
    }

    if (!pets) {
      issues.push('no-pets')
    } else if (!desktop) {
      issues.push('no-desktop-pets')
    }
  } catch {
    issues.push('invalid-library')
  }

  const invalid = [...videos.values()].filter(ok => !ok).length

  if (invalid) {
    issues.push('invalid-webm')
  }

  return {
    ok: !issues.length,
    pets,
    desktop,
    videos: videos.size,
    invalid,
    missing: files,
    issues: [...new Set(issues)]
  }
}
