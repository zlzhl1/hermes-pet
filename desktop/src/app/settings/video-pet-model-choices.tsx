import { useEffect, useId, useState } from 'react'
import { useStore } from '@nanostores/react'
import { hermesApiAs, resolveOwnerNow } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import { petModelCatalog, type PetModelCatalog } from '../../../electron/video-pet-models'
type CatalogStatus = 'loading' | 'ready' | 'empty' | 'error' | 'unavailable'
export function usePetModelChoices() {
  const profile = useStore($activeGatewayProfile),
    connection = useStore($connection)
  const scope = videoPetScope(connection, profile)
  const [catalog, setCatalog] = useState<PetModelCatalog>({ providers: [] })
  const [status, setStatus] = useState<CatalogStatus>('loading')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setCatalog({ providers: [] })
    if (!window.hermesDesktop?.api) {
      setStatus('unavailable')
      return
    }
    setStatus('loading')
    const owner = resolveOwnerNow({ connectionId: connection?.connectionId, profile })
    const load = async () => {
      try {
        let next = petModelCatalog(
          await hermesApiAs(owner, { path: '/api/model/options?explicit_only=1', timeoutMs: 25000 })
        )
        if (!active) return
        if (!next.providers.length)
          next = petModelCatalog(
            await hermesApiAs(owner, {
              path: '/api/model/options?include_unconfigured=1&explicit_only=1',
              timeoutMs: 25000
            })
          )
        if (!active) return
        setCatalog(next)
        setStatus(next.providers.some(item => item.models.length) ? 'ready' : 'empty')
      } catch {
        if (active) setStatus('error')
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [scope, revision])
  return { ...catalog, status, retry: () => setRevision(value => value + 1) }
}
interface Props {
  catalog: PetModelCatalog
  provider: string
  model: string
  providerLabel: string
  modelLabel: string
  onChange: (provider: string, model: string) => void
}
export function PetModelChoices({ catalog, provider, model, providerLabel, modelLabel, onChange }: Props) {
  const id = useId(),
    field = 'w-full rounded-md border border-border bg-background p-1.5 text-sm'
  const models = catalog.providers.find(item => item.id === provider)?.models ?? []
  return (
    <>
      <label className="grid gap-1 text-sm">
        {providerLabel}
        <input
          className={field}
          list={id + '-providers'}
          value={provider}
          onChange={event => onChange(event.target.value, '')}
        />
      </label>
      <datalist id={id + '-providers'}>
        {catalog.providers.map(item => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </datalist>
      <label className="grid gap-1 text-sm">
        {modelLabel}
        <input
          className={field}
          list={id + '-models'}
          value={model}
          onChange={event => onChange(provider, event.target.value)}
        />
      </label>
      <datalist id={id + '-models'}>
        {models.map(item => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </datalist>
    </>
  )
}
