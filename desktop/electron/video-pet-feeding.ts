import { randomUUID } from 'node:crypto'

import { BrowserWindow, screen } from 'electron'

import type { VideoPet } from './video-pet-types'

// Keep this transient scene isolated from the desktop renderer and its privileged preload.
export class VideoPetFeeding {
  private scene?: BrowserWindow
  close() {
    this.scene?.destroy()
  }
  open(owner: BrowserWindow, pet: VideoPet, desktop: boolean, language: 'zh' | 'en') {
    const clips = pet.feeding?.map(name => pet.clips.find(c => c.name === name)?.url)

    if (clips?.length !== 5 || !clips.every(Boolean)) {
      return
    }

    this.close()
    const bounds = screen.getDisplayMatching(owner.getBounds()).workArea

    const scene = new BrowserWindow({
      ...bounds,
      show: false,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false }
    })

    this.scene = scene
    const restore = desktop && owner.isVisible()
    scene.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    scene.webContents.on('will-navigate', event => event.preventDefault())
    scene.webContents.on('before-input-event', (_event, key) => {
      if (key.key === 'Escape') {
        scene.destroy()
      }
    })
    const close = () => scene.destroy()
    owner.once('closed', close)
    scene.once('closed', () => {
      owner.removeListener('closed', close)

      if (this.scene === scene) {
        this.scene = undefined
      }

      if (restore && !owner.isDestroyed()) {
        owner.showInactive()
      }
    })
    scene.once('ready-to-show', () => {
      if (owner.isDestroyed() || scene.isDestroyed()) {
        return
      }

      if (restore) {
        owner.hide()
      }

      scene.show()
    })
    const nonce = randomUUID()
    const zh = language === 'zh'

    const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'nonce-${nonce}';media-src hermes-pet:;style-src 'unsafe-inline'">
    <title>Hermes · Rice</title>
    <style>
    body{margin:0;cursor:crosshair;height:100vh;overflow:hidden;background:#1426392e;user-select:none;font:16px system-ui}
    header{position:fixed;top:24px;left:50%;transform:translateX(-50%);background:#fffffff5;padding:10px 18px;border-radius:18px;display:flex;align-items:center;gap:14px;white-space:nowrap}
    button{background:#dfefec;border:none;border-radius:10px;cursor:pointer;padding:9px 14px;font:inherit}button[aria-pressed=true]{background:#125845;color:white}
    video{position:fixed;bottom:0;width:min(${pet.settings.width}px,100vw);aspect-ratio:16/9;pointer-events:none}
    i{position:fixed;bottom:5%;font:46px system-ui;transform:translateX(-50%);pointer-events:none}
    </style>
    <video muted autoplay playsinline loop></video>
    <header>${zh ? '点击投喂' : 'Click to feed'} <button aria-pressed="true">🍚</button><button>🍙</button><output>0</output><button>${zh ? '结束' : 'Finish'} · Esc</button></header>
    <script nonce="${nonce}">
    const clips=${JSON.stringify(clips).replaceAll('<', '\\u003c')}
    const video=document.querySelector('video'),buttons=document.querySelectorAll('button'),score=document.querySelector('output'),queue=[]
    let x=innerWidth/2,kind=0,eating=false,last=performance.now(),current=-1
    function play(n,loop=true){
      if(current===n)return
      current=n
      video.loop=loop;video.src=clips[n];video.play().catch(()=>{})
    }
    video.onerror=()=>{score.textContent='${zh ? '视频不可用' : 'Video unavailable'}'}
    function frame(t){
      const food=queue[0],step=Math.min(60,t-last)*0.54
      last=t
      if(!eating && food){
        const delta=food.x-x
        if(Math.abs(delta)<=step){
          x=food.x;eating=true;play(3+food.kind,false)
        }else{
          x+=Math.sign(delta)*step
          video.style.transform='scaleX('+(delta>0?-1:1)+')'
          play(food.kind)
        }
      }else if(!eating)play(2)
      video.style.left=x-video.offsetWidth/2+'px'
      requestAnimationFrame(frame)
    }
    video.onended=()=>{
      if(!eating)return
      queue.shift().node.remove()
      score.value=String(Number(score.value)+1)
      eating=false;current=-1
    }
    buttons[2].onclick=()=>window.close()
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape')window.close()
    })
    for(let k=0;k<2;k++)buttons[k].onclick=()=>{
      kind=k;for(let j=0;j<2;j++)buttons[j].setAttribute('aria-pressed',String(j===kind))
    }
    document.onpointerdown=e=>{
      if(e.target.closest('header')||e.button!==0||queue.length>=10)return
      const node=document.createElement('i')
      const at=Math.max(55,Math.min(innerWidth-55,e.clientX))
      node.style.left=at+'px'
      node.textContent=buttons[kind].textContent
      document.body.append(node)
      queue.push({node,x:at,kind})
    }
    requestAnimationFrame(frame)
    </script>`

    void scene.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {
      if (!scene.isDestroyed()) {
        scene.destroy()
      }
    })
  }
}
