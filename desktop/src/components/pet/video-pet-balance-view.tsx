import { createElement, useState, type CSSProperties } from 'react'
import { petBalanceLayouts, type PetBalanceNode } from '../../../electron/video-pet-balance-layout'
import { petBalancePages } from '../../../electron/video-pet-balance-pages'
import type { PetBalanceResult } from '../../../electron/video-pet-balance'
function nodeView(node: PetBalanceNode, key: number): React.ReactNode {
  const props = { key, style: node.style as CSSProperties }
  if (node.tag === 'img') return <img {...props} src={node.src} alt={node.text ?? ''} referrerPolicy="no-referrer" />
  return createElement(node.tag, props, node.text, ...(node.children ?? []).map(nodeView))
}
export function VideoPetBalanceView({ result }: { result: PetBalanceResult }) {
  const [page, setPage] = useState(0)
  const pages = result.shape === 'custom' ? petBalanceLayouts(result.data ?? {}) : petBalancePages(result)
  const active = page % pages.length
  return (
    <div
      role={pages.length > 1 ? 'button' : undefined}
      tabIndex={pages.length > 1 ? 0 : undefined}
      aria-label={pages.length > 1 ? '切换余额页 / Next balance page' : undefined}
      data-video-pet-balance-page={active + 1}
      onClick={() => setPage(value => (value + 1) % pages.length)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          setPage(value => (value + 1) % pages.length)
        }
      }}
      className="break-words"
    >
      {nodeView(pages[active], active)}
      {pages.length > 1 && (
        <div className="mt-1 text-center text-xs opacity-60">
          {active + 1}/{pages.length} · 点击切换 / Next
        </div>
      )}
    </div>
  )
}
