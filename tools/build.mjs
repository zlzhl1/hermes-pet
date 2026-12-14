// Copyright 2026 zlzhl1. Licensed under Apache-2.0.
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

const player = await build({
  entryPoints: ['desktop/electron/video-pet-browser.ts'],
  bundle: true, write: false, minify: true, platform: 'browser', target: 'es2022'
})
const options = {
  bundle: true, platform: 'node', target: 'node22', external: ['electron'],
  define: {
    __VIDEO_PET_PLAYER__: JSON.stringify(player.outputFiles[0].text),
    __VIDEO_PET_LICENSE__: JSON.stringify(await readFile('licenses/dsh-pet-MIT.txt', 'utf8'))
  }
}
await build({ ...options, entryPoints: ['tools/core.ts'], outfile: 'dist/core.cjs', format: 'cjs' })
await build({
  ...options, entryPoints: ['desktop/electron/video-pet-windows.ts'],
  outfile: 'dist/windows.mjs', format: 'esm',
  banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" }
})
console.log('Built the role library, browser player and native window host.')
