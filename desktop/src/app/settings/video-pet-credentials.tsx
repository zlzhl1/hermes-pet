import { useEffect, useId, useRef, useState } from 'react'
import type { VideoPetBridge } from '../../../electron/video-pet-types'
interface Props {
  api: VideoPetBridge
  scope: string
  language: 'zh' | 'en'
}
export function VideoPetCredentials({ api, scope, language }: Props) {
  const id = useId()
  const zh = language === 'zh'
  const [references, setReferences] = useState<string[]>([])
  const [providers, setProviders] = useState<{ id: string; name: string; reference?: string }[]>([])
  const [reference, setReference] = useState('')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const owner = useRef(0)
  useEffect(() => {
    owner.current += 1
    let active = true
    setReferences([])
    setProviders([])
    setSecret('')
    setReference('')
    setError('')
    setBusy(false)
    if (typeof api.credentials !== 'function') return
    void api
      .credentials(scope)
      .then(result => {
        if (!active) return
        if (!result.ok) {
          setError(result.error)
          return
        }
        setReferences(result.references ?? [])
        setProviders(result.providers ?? [])
      })
      .catch(failure => {
        if (active) setError(String(failure))
      })
    return () => {
      active = false
      owner.current += 1
    }
  }, [api, scope])
  async function save(key: string, value: string) {
    const requested = owner.current
    setBusy(true)
    setError('')
    try {
      const result = await api.credentials(scope, { reference: key, secret: value })
      if (owner.current !== requested) return
      if (!result.ok) {
        setError(result.error)
        return
      }
      setReferences(result.references ?? [])
      setProviders(result.providers ?? [])
      setSecret('')
    } catch (failure) {
      if (owner.current === requested) setError(String(failure))
    } finally {
      if (owner.current === requested) setBusy(false)
    }
  }
  if (typeof api.credentials !== 'function') return null
  return (
    <fieldset className="mt-3 grid gap-2 rounded-md border border-border p-3">
      <legend className="text-sm font-medium">{zh ? '余额服务凭据' : 'Balance credentials'}</legend>
      <p className="text-xs text-muted-foreground">
        {zh
          ? '凭据只属于当前配置档；保存后仅显示引用名。'
          : 'Credentials belong to this profile. Saved values are not displayed.'}
      </p>
      <label className="grid gap-1 text-sm">
        {zh ? '凭据引用名' : 'Credential reference'}
        <input
          className="rounded-md border border-border bg-background p-1.5"
          value={reference}
          onChange={event => setReference(event.target.value)}
          list={id}
        />
      </label>
      <datalist id={id}>
        {[
          ...new Set([
            ...references,
            ...providers.flatMap(provider => (provider.reference ? [provider.reference] : []))
          ])
        ].map(value => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <label className="grid gap-1 text-sm">
        {zh ? 'API Key' : 'API key'}
        <input
          className="rounded-md border border-border bg-background p-1.5"
          type="password"
          autoComplete="off"
          value={secret}
          onChange={event => setSecret(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="rounded-md border border-border px-2 py-1 text-sm"
        disabled={busy || !reference.trim() || !secret.trim()}
        onClick={() => void save(reference.trim(), secret)}
      >
        {zh ? '绑定凭据' : 'Bind credential'}
      </button>
      {references.map(key => (
        <div key={key} className="flex items-center justify-between gap-2 text-sm">
          <code>{key}</code>
          <button type="button" disabled={busy} className="underline" onClick={() => void save(key, '')}>
            {zh ? '移除绑定' : 'Remove binding'}
          </button>
        </div>
      ))}
      {providers.length > 0 && (
        <ul className="text-xs text-muted-foreground">
          {providers.map(provider => (
            <li key={provider.id}>
              {provider.name}
              {provider.reference ? ' · ' + provider.reference : ''}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  )
}
