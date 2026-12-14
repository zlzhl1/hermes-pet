import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import type { VideoPet, VideoPetBridge } from '../../../electron/video-pet-types'

interface Props {
  api: VideoPetBridge
  scope: string
  pet: VideoPet
  language: 'zh' | 'en'
}

export function VideoPetPackEditor({ api, scope, pet, language }: Props) {
  const zh = language === 'zh'
  const [expanded, setExpanded] = useState(false)
  const [clipId, setClipId] = useState(pet.clips[0]?.id ?? '')
  const [author, setAuthor] = useState('')
  const [source, setSource] = useState('')
  const [license, setLicense] = useState('')
  const [cut, setCut] = useState({ name: '', start: '0', end: '', x: '0', y: '0' })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const clip = pet.clips.find(item => item.id === clipId) ?? pet.clips[0]

  async function addClips() {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      const count = await api.addClips(scope, pet.id)
      setMessage(
        count === null
          ? zh
            ? '已取消追加'
            : 'Import cancelled'
          : (zh ? '已追加动作视频：' : 'Added animations: ') + count
      )
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }

  async function encode() {
    if (!clip) {
      return
    }

    setError('')
    setMessage('')
    setBusy(true)

    try {
      await api.encodeClip(scope, pet.id, clip.id, {
        name: cut.name.trim(),
        start: Number(cut.start),
        end: cut.end ? Number(cut.end) : undefined,
        x: Number(cut.x),
        y: Number(cut.y)
      })
      setMessage((zh ? '已生成透明动作 · ' : 'Encoded · ') + cut.name)
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }

  async function exportPack() {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      const folder = await api.exportPack(scope, pet.id, { author, source, license })
      setMessage(folder ? (zh ? '已导出：' : 'Exported: ') + folder : zh ? '已取消导出' : 'Export cancelled')
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <details data-video-pet-pack onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm">
        {zh ? '动作预览与角色包导出' : 'Preview animations and export pack'}
      </summary>
      {expanded && (
        <div className="mt-3 space-y-3">
          <Button disabled={busy} onClick={() => void addClips()} size="sm" variant="outline">
            {zh ? '给这个角色追加动作视频' : 'Add animation videos to this role'}
          </Button>
          <div className="space-y-1">
            <Button
              onClick={() => {
                setError('')
                void api.openBrowser(scope, pet.id).catch(reason => setError(String(reason)))
              }}
              size="sm"
              variant="outline"
            >
              {zh ? '在浏览器中连接 Hermes' : 'Connect to Hermes in browser'}
            </Button>
            <p className="text-xs text-muted-foreground">
              {zh
                ? '先开启本地桌宠 API。仅限本机，一小时内可用，重新打开会让旧链接失效。'
                : 'Enable the local pet API first. Local access for one hour. Opening again revokes the previous link.'}
            </p>
          </div>
          <label className="block space-y-1 text-sm">
            <span>{zh ? '预览动作' : 'Animation preview'}</span>
            <select
              aria-label={zh ? '预览动作' : 'Animation preview'}
              className="w-full rounded border bg-background p-2"
              onChange={event => setClipId(event.target.value)}
              value={clip?.id ?? ''}
            >
              {pet.clips.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {clip && (
            <video
              aria-label={zh ? '透明视频预览' : 'Transparent video preview'}
              autoPlay
              className="aspect-video max-h-64 w-full object-contain"
              controls
              key={clip.id}
              loop
              muted
              playsInline
              src={clip.url}
            />
          )}
          <details data-video-pet-cut>
            <summary className="cursor-pointer text-sm">
              {zh ? '剪辑帧与调整锚点' : 'Trim frames and adjust anchor'}
            </summary>
            <p className="my-2 text-xs text-muted-foreground">
              {zh
                ? '从第 0 帧开始，结束帧不计入，留空保留到片尾。正值向右、向下移动，超出画布会裁掉。使用本机 FFmpeg 另存透明 VP9 视频。'
                : 'Zero-based frames, exclusive end. Blank keeps the rest. Positive offsets move right and down. Crops outside the canvas. Requires FFmpeg.'}
            </p>
            <div className="grid grid-cols-2 gap-2 text-sm">
              {(
                [
                  ['name', zh ? '新动作名' : 'New clip name'],
                  ['start', zh ? '起始帧' : 'Start frame'],
                  ['end', zh ? '结束帧' : 'End frame'],
                  ['x', zh ? '水平偏移 (%)' : 'Horizontal offset (%)'],
                  ['y', zh ? '垂直偏移 (%)' : 'Vertical offset (%)']
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <Input
                    disabled={busy}
                    onChange={e => setCut({ ...cut, [key]: e.target.value })}
                    type={key === 'name' ? 'text' : 'number'}
                    value={cut[key]}
                  />
                </label>
              ))}
            </div>
            <Button
              className="mt-2"
              disabled={busy || !cut.name.trim()}
              onClick={() => void encode()}
              size="sm"
              variant="outline"
            >
              {zh ? '另存透明动作' : 'Save transparent clip'}
            </Button>
          </details>
          <p className="text-sm text-muted-foreground">
            {zh
              ? '导出同一角色包的所有实例、动作、配图、字体和音效。可通过“导入角色包”重新载入 config.jsonc。双击 index.html 可离线播放和拖动。分享前请检查自定义配置和素材许可。'
              : 'Exports all instances, animations, images, fonts and sounds in this pack. Reimport config.jsonc using Import pack. Open index.html for offline playback and dragging. Check custom settings and asset rights before sharing.'}
          </p>
          {(
            [
              ['author', zh ? '素材作者' : 'Asset author', author, setAuthor],
              ['source', zh ? '素材来源' : 'Asset source', source, setSource],
              ['license', zh ? '素材许可（未知可留空）' : 'Asset license (leave blank if unknown)', license, setLicense]
            ] as const
          ).map(([key, label, value, change]) => (
            <label className="block space-y-1 text-sm" key={key}>
              <span>{label}</span>
              <Input disabled={busy} maxLength={4000} onChange={event => change(event.target.value)} value={value} />
            </label>
          ))}
          <Button disabled={busy} onClick={() => void exportPack()} size="sm" variant="outline">
            {zh ? '导出完整角色包' : 'Export complete pack'}
          </Button>
          {message && (
            <p className="break-all text-sm" role="status">
              {message}
            </p>
          )}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </details>
  )
}
