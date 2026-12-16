interface Button { label: string; command: string }
interface Row {
  title: string
  text?: string
  clip?: string
  watched?: string
  buttons?: Button[]
}
interface Panel {
  title: string
  close: string
  actions?: Button[]
  search?: string
  query?: string
  rows?: Row[]
}

export function createRolePanel(urls: Map<string, string>, send: (command: string) => void) {
  let panel: HTMLElement | undefined
  let toast: HTMLElement | undefined
  let cleanup: (() => void) | undefined

  function close() {
    cleanup?.()
    panel?.remove()
    panel = undefined
  }

  function draw(data: Panel | null) {
    const focused = panel?.querySelector('input') === document.activeElement
    const offset = panel?.scrollTop ?? 0
    close()

    if (!data || typeof data.title !== 'string') {return}
    const root = document.createElement('section')
    panel = root
    root.className = 'companion-panel'
    root.style.cssText = 'position:fixed;top:8px;right:8px;z-index:2147483646;background:#fffbf2;color:#382723;border:1px solid #ddcdb7;border-radius:16px;padding:12px;width:min(388px,calc(100vw - 18px));box-sizing:border-box;max-height:calc(100vh - 16px);overflow:auto;box-shadow:0 5px 20px #281b1926;font:14px/1.55 Microsoft YaHei,sans-serif;pointer-events:auto;user-select:text'
    document.body.append(root)

    const button = (parent: HTMLElement, item: Button) => {
      const element = document.createElement('button')
      element.textContent = String(item.label).slice(0, 72)
      element.style.cssText = 'border:0;border-radius:9px;padding:5px 9px;margin:3px;background:#465e71;color:white;cursor:pointer;font:inherit'
      element.onclick = () => send(String(item.command).slice(0, 256))
      parent.append(element)

      return element
    }

    const dismiss = button(root, { label: '收起', command: data.close })
    dismiss.style.float = 'right'

    dismiss.onclick = () => { close(); send(data.close) }
    const title = document.createElement('strong')
    title.textContent = data.title.slice(0, 96)
    title.style.cssText = 'display:block;line-height:34px'
    root.append(title)

    for (const action of data.actions?.slice(0, 16) ?? []) {button(root, action)}

    if (data.search) {
      const input = document.createElement('input')
      input.placeholder = data.search
      input.value = data.query ?? ''
      input.maxLength = 80
      input.style.cssText = 'width:95%;padding:7px;border:1px solid #dfcbb0;border-radius:8px;margin:8px 0;background:white;color:#302322'

      input.oninput = () => { if (!input.matches(':disabled')) {send('search/' + input.value)} }
      root.append(input)

      if (focused) {input.focus()}
    }

    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {continue}
        const cover = entry.target as HTMLVideoElement
        cover.src = cover.dataset.preview!
        observer.unobserve(cover)
      }
    }, { root })

    cleanup = () => observer.disconnect()
    let active: HTMLVideoElement | undefined

    for (const row of data.rows?.slice(0, 480) ?? []) {
      const section = document.createElement('div')
      section.style.cssText = 'padding:9px 0;border-top:1px solid #eadfce;overflow:auto'
      root.append(section)
      const source = row.clip && urls.get(row.clip)

      if (source && row.watched) {
        const cover = document.createElement('video')
        cover.muted = true
        cover.dataset.preview = source + '#t=5'
        cover.style.cssText = 'width:80px;float:right'
        section.append(cover)
        observer.observe(cover)
      }

      const label = document.createElement('strong')
      label.textContent = row.title
      section.append(label)

      if (row.text) {
        const paragraph = document.createElement('div')
        paragraph.textContent = row.text
        section.append(paragraph)
      }

      if (source) {
        const play = button(section, { label: row.watched ? '播放' : '提前看', command: '' })

        play.onclick = () => {
          active?.remove()
          const video = document.createElement('video')
          active = video
          video.src = source
          video.muted = true
          video.controls = true
          video.style.width = '100%'
          section.append(video)
          let viewed = 0
          let last = 0

          video.ontimeupdate = () => {
            const diff = video.currentTime - last
            const rect = video.getBoundingClientRect()
            const frame = root.getBoundingClientRect()

            if (!document.hidden && diff > 0 && diff < 0.8 && rect.top >= frame.top && rect.bottom <= frame.bottom) {viewed += diff}
            last = video.currentTime
          }

          video.onended = () => {
            if (row.watched && !document.hidden && viewed >= video.duration * 0.9) {send(row.watched)}
          }

          void video.play()
          video.scrollIntoView({ block: 'nearest' })
        }
      }

      for (const action of row.buttons?.slice(0, 8) ?? []) {button(section, action)}
    }

    root.scrollTop = focused ? 0 : offset
  }

  function message(text: string, action?: string) {
    toast?.remove()
    const element = document.createElement('div')
    toast = element
    element.textContent = text.slice(0, 240)
    element.style.cssText = 'position:fixed;z-index:2147483647;top:8px;left:8%;width:84%;border-radius:12px;background:#fff7ee;color:#583828;padding:8px;text-align:center;pointer-events:none'

    if (action) {
      element.className = 'companion-panel'
      element.style.pointerEvents = 'auto'

      element.onclick = () => { element.remove(); send(action) }
    }

    document.body.append(element)
    setTimeout(() => element.remove(), action ? 12000 : 6000)
  }

  return { draw, message, dispose: () => { close(); toast?.remove() } }
}
