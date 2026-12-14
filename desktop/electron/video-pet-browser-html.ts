import type { VideoPet } from './video-pet-types'

export interface PortablePet {
  name: string
  width: number
  ratio: number
  physics: VideoPet['settings']['physics']
  clips: string[]
  feeding?: string[]
  cues: VideoPet['cues']
}

export function portablePetHtml(pet: VideoPet, live = false) {
  const data: PortablePet = {
    name: pet.settings.name,
    width: pet.settings.width,
    ratio: pet.bodyWidthRatio,
    physics: pet.settings.physics,
    clips: pet.clips.map(clip => clip.name),
    feeding: pet.feeding,
    cues: pet.cues
  }

  const json = JSON.stringify(data).replaceAll('<', '\\u003c')

  return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; media-src 'self' ${live ? '' : 'file:'}; connect-src ${live ? "'self'" : "'none'"}; base-uri 'none'; form-action 'none'">
<title>Hermes 桌宠</title>
<style>
:root{font:15px/1.5 system-ui,sans-serif;color:#223951;background:#e6f0ef}
body{margin:0;overflow:hidden;background:radial-gradient(ellipse at 60% 39%,#fffefa,#d6e7eb);height:100dvh}
main{position:fixed;inset:0 auto auto 0;aspect-ratio:16/9}
video{display:block;width:100%;height:100%;touch-action:none;user-select:none;cursor:grab}
video:active{cursor:grabbing}
#rice{background:#d6e7eb;width:100vw;height:100dvh;max-height:none;max-width:none;padding:0;border:0;overflow:hidden;touch-action:none}
#rice header{position:relative;display:flex;gap:12px;align-items:center;justify-content:center}
#rice button[aria-pressed=true]{background:#216360}
#rice video{position:absolute;bottom:0;left:50%;translate:-50% 0;aspect-ratio:16/9;height:auto;pointer-events:none}
#rice i{position:absolute;bottom:4%;font:38px system-ui;translate:-50% 0}
#live input{max-width:68%}#live p{overflow-wrap:anywhere;max-height:30vh;overflow:auto}
details{max-height:80dvh;overflow:auto;position:fixed;top:max(env(safe-area-inset-top),16px);left:16px;max-width:calc(100vw - 64px);background:#ffffffef;border:1px solid #fff;padding:12px 16px;border-radius:16px;box-shadow:0 6px 32px #335c7821}
summary{cursor:pointer;font-weight:600}
button,select{font:inherit;color:inherit;background:#eff5f7;border:0;border-radius:9px;padding:8px;margin-top:12px;cursor:pointer}
select{max-width:100%}
#play{color:white;background:#216360}
output{display:block;max-width:18em}
</style>
<main><video muted playsinline aria-label="透明视频桌宠"></video></main>
<details><summary>动作与互动</summary>
<select aria-label="动作"></select> <button id="play">播放</button>
<br><button id="recall">回到中央</button> <button id="motion">开启体感</button>
${live ? '<div id="live"><input maxlength="2000" placeholder="跟桌宠说点什么" aria-label="消息"><button id="send">发送</button><p>已连接本机 Hermes</p></div>' : ''}
<button hidden id="feed">吃白饭</button><output></output></details>
<script id="pack" type="application/json">${json}</script>
<script src="player.js"></script></html>`
}
