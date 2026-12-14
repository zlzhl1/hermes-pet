const { ipcRenderer } = require('electron')
window.addEventListener('DOMContentLoaded', () => {
  const video = document.querySelector('video')
  const { clips, cues } = JSON.parse(document.getElementById('settings').textContent)
  function play(index) {
    video.src = './webm/' + encodeURIComponent(clips[index]) + '.webm'
    video.play().catch(error => {
      if (error.name !== 'AbortError') console.error(error.message)
    })
  }
  function cue(name) {
    const group = cues[name] ?? []
    play(Math.max(0, clips.indexOf(group[Math.floor(Math.random() * group.length)])))
  }
  ipcRenderer.on('action', (_event, index) => {
    if (Number.isInteger(index) && clips[index]) play(index)
  })
  video.onended = () => cue('idle')
  let start,
    moved = false
  video.onpointerdown = e => {
    if (e.button !== 0) return
    video.setPointerCapture(e.pointerId)
    start = { x: e.screenX, y: e.screenY }
    moved = false
    ipcRenderer.send('drag', 'start')
  }
  video.onpointermove = e => {
    if (!start) return
    if (!moved && Math.hypot(e.screenX - start.x, e.screenY - start.y) > 4) {
      moved = true
      cue('drag')
    }
    if (moved) ipcRenderer.send('drag', 'move')
  }
  video.onlostpointercapture = () => {
    start = null
    ipcRenderer.send('drag', 'end')
    cue(moved ? 'idle' : 'click')
  }
  video.requestVideoFrameCallback(() => ipcRenderer.send('decoded', video.videoWidth, video.videoHeight))
  cue('idle')
})
