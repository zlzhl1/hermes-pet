import type { PortablePet } from './video-pet-browser-html'

export function webFeeding(pet: PortablePet, stop: () => void) {
  const clips = pet.feeding
  const button = document.querySelector<HTMLButtonElement>('#feed')!

  if (clips?.length !== 5 || clips.some(name => !pet.clips.includes(name))) {
    return
  }

  button.hidden = false

  button.onclick = () => {
    stop()
    const dialog = document.createElement('dialog')
    dialog.id = 'rice'
    dialog.innerHTML =
      '<video muted playsinline></video><header><button aria-pressed="true">🍚</button><button>🍙</button><output>0</output><button>结束</button></header>'
    document.body.append(dialog)
    dialog.showModal()

    const video = dialog.querySelector('video')!,
      buttons = dialog.querySelectorAll('button'),
      score = dialog.querySelector('output')!

    let kind = 0,
      busy = false

    const queue: { x: number; kind: number; node: HTMLElement }[] = []

    function play(index: number, loop = true) {
      video.pause()
      video.removeAttribute('src')
      video.load()
      video.loop = loop
      video.src = 'webm/' + encodeURIComponent(clips![index]) + '.webm'
      void video.play().catch(error => {
        if (error.name !== 'AbortError') {
          dialog.close()
        }
      })
    }

    function chase() {
      const food = queue[0]

      if (!food) {
        busy = false
        play(2)

        return
      }

      busy = true
      const from = video.getBoundingClientRect().left + video.offsetWidth / 2
      const duration = Math.max(220, Math.round(Math.abs(from - food.x) / 0.55))
      video.style.transform = food.x > from ? 'scaleX(-1)' : 'none'
      play(food.kind)
      const movement = video.animate([{ left: from + 'px' }, { left: food.x + 'px' }], { duration })

      movement.onfinish = () => {
        if (!dialog.open) {
          return
        }

        video.style.left = food.x + 'px'
        play(3 + food.kind, false)
      }
    }

    video.onended = () => {
      const item = queue.shift()

      if (!item) {return}
      item.node.remove()
      score.value = String(Number(score.value) + 1)
      // Complete the previous decoder's ended event before reusing the element.
      requestAnimationFrame(() => {
        if (dialog.open) {chase()}
      })
    }

    buttons[2].onclick = () => dialog.close()

    for (const i of [0, 1]) {
      buttons[i].onclick = () => {
        kind = i

        for (const j of [0, 1]) {
          buttons[j].setAttribute('aria-pressed', String(j === kind))
        }
      }
    }

    dialog.onpointerdown = event => {
      if ((event.target as Element).closest('header') || event.button !== 0 || queue.length >= 10) {
        return
      }

      const node = document.createElement('i')
      const x = Math.max(52, Math.min(innerWidth - 52, event.clientX))
      node.style.left = x + 'px'
      node.textContent = buttons[kind].textContent
      dialog.append(node)
      queue.push({ x, kind, node })

      if (!busy) {
        chase()
      }
    }

    dialog.onclose = () => {
      video.pause()
      dialog.remove()
      document.querySelector('main video')?.dispatchEvent(new Event('resume-pet'))
    }

    video.style.width = Math.min(pet.width, innerWidth) + 'px'
    play(2)
  }
}
