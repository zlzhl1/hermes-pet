import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { VideoPetNotes } from '@/app/settings/video-pet-notes'
import { VideoPetTodos } from '@/app/settings/video-pet-todos'
import { Button } from '@/components/ui/button'

import type { VideoPetPanelContext, VideoPetPanelSize } from '../../../electron/video-pet-types'

import { VideoPetPanelChat } from './video-pet-panel-chat'

function DesktopPetPanel() {
  const api = window.hermesDesktop?.videoPets
  const [context, setContext] = useState<VideoPetPanelContext | null>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [size, setSize] = useState<VideoPetPanelSize>('medium')
  useEffect(() => {
    if (!api) {
      return
    }

    let active = true,
      received = false

    const stop = api.onPanelContext(value => {
      received = true
      setContext(value)
      setFilter(null)
    })

    void api.getPanelContext().then(value => {
      if (active && !received) {
        setContext(value)
      }
    })

    return () => {
      active = false
      stop()
    }
  }, [api])

  const close = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }

    void api?.controlPanel('close')
  }

  if (!api || !context) {
    return null
  }

  const zh = context.language === 'zh'

  const open = (panel: 'todos' | 'notes' | 'chat', id: string | null) => {
    setFilter(id)
    setContext({ ...context, panel })
  }

  return (
    <main
      className="h-screen overflow-auto rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-nous"
      data-video-pet-panel={context.panel}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}
    >
      <nav aria-label={zh ? '桌宠面板' : 'Pet panel'} className="mb-3 flex flex-wrap items-center gap-2">
        <Button onClick={() => open('chat', null)} size="sm" variant="ghost">
          {zh ? '聊天' : 'Chat'}
        </Button>
        <Button onClick={() => open('todos', null)} size="sm" variant="ghost">
          {zh ? '待办' : 'Tasks'}
        </Button>
        <Button onClick={() => open('notes', null)} size="sm" variant="ghost">
          {zh ? '笔记' : 'Notes'}
        </Button>
        <div aria-label={zh ? '面板大小' : 'Panel size'} className="ml-auto flex gap-1">
          {(['small', 'medium', 'large'] as const).map((value, index) => (
            <Button
              aria-pressed={value === size}
              key={value}
              onClick={() => {
                void api.controlPanel(value).then(ok => {
                  if (ok) {
                    setSize(value)
                  }
                })
              }}
              size="sm"
              variant={value === size ? 'secondary' : 'ghost'}
            >
              {zh ? ['小', '中', '大'][index] : ['Small', 'Medium', 'Large'][index]}
            </Button>
          ))}
        </div>
      </nav>
      {context.panel === 'chat' ? (
        <VideoPetPanelChat api={api} close={close} context={context} key={context.scope + context.petId} />
      ) : context.panel === 'todos' ? (
        <VideoPetTodos
          api={api}
          close={close}
          closeLabel={zh ? '关闭' : 'Close'}
          focusTask={filter}
          language={context.language}
          openNotes={id => open('notes', id)}
          scope={context.scope}
        />
      ) : (
        <VideoPetNotes
          api={api}
          close={close}
          closeLabel={zh ? '关闭' : 'Close'}
          filterTask={filter}
          language={context.language}
          openTodos={id => open('todos', id)}
          scope={context.scope}
        />
      )}
    </main>
  )
}

export function mountDesktopPetPanel() {
  const root = document.getElementById('root')

  if (root) {
    createRoot(root).render(<DesktopPetPanel />)
  }
}
