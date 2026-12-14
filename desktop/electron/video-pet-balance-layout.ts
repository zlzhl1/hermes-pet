export interface PetBalanceNode {
  tag: 'div' | 'span' | 'i' | 'b' | 'strong' | 'em' | 'img'
  text?: string
  src?: string
  style?: Record<string, string>
  children?: PetBalanceNode[]
}
const tags = new Set(['div', 'span', 'i', 'b', 'strong', 'em', 'img'])
const styles = new Set(
  'display flex flexDirection flexWrap alignItems justifyContent gap margin marginTop marginRight marginBottom marginLeft padding paddingTop paddingRight paddingBottom paddingLeft width height minWidth maxWidth minHeight maxHeight color fontSize fontWeight fontStyle lineHeight letterSpacing textAlign textDecoration whiteSpace verticalAlign fontVariantNumeric background backgroundColor border borderTop borderBottom borderLeft borderRight borderRadius overflow opacity'.split(
    ' '
  )
)
const banned = /url\(|expression|javascript:|vbscript:|@import|\\|\/\*/i
function parseNode(value: unknown, depth: number, budget: { nodes: number }): PetBalanceNode {
  if (!value || typeof value !== 'object' || depth >= 6 || ++budget.nodes > 200)
    throw Error('Invalid custom balance layout size.')
  const raw = value as Record<string, unknown>
  if (typeof raw.tag !== 'string' || !tags.has(raw.tag)) throw Error('Invalid custom balance tag.')
  const node: PetBalanceNode = { tag: raw.tag as PetBalanceNode['tag'] }
  if (typeof raw.text === 'string' && raw.text) node.text = raw.text.slice(0, 120)
  if (node.tag === 'img') {
    const src = typeof raw.src === 'string' ? raw.src.trim() : ''
    if (!/^https?:\/\//i.test(src) || src.length > 512) throw Error('Invalid custom balance image.')
    node.src = src
  }
  if (raw.style && typeof raw.style === 'object' && !Array.isArray(raw.style)) {
    const filtered = Object.entries(raw.style).filter(
      ([key, value]) =>
        styles.has(key) && typeof value === 'string' && value.trim() && value.trim().length <= 64 && !banned.test(value)
    )
    if (filtered.length)
      node.style = Object.fromEntries(filtered.map(([key, value]) => [key, (value as string).trim()]))
  }
  if (Array.isArray(raw.children)) {
    if (raw.children.length > 24) throw Error('Too many custom balance children.')
    if (raw.children.length) node.children = raw.children.map(child => parseNode(child, depth + 1, budget))
  }
  return node
}
export function petBalanceLayouts(data: Record<string, unknown>): PetBalanceNode[] {
  const pages = Array.isArray(data.views)
    ? data.views
    : [data.rows, ...(data.detailRows === undefined ? [] : [data.detailRows])]
  if (!pages.length || pages.length > 4) throw Error('Invalid custom balance page count.')
  return pages.map(page => parseNode(page, 0, { nodes: 0 }))
}
export function petBalanceNodeText(node: PetBalanceNode): string {
  return [node.text ?? '', ...(node.children ?? []).map(petBalanceNodeText)].filter(Boolean).join(' ')
}
