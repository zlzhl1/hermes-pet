import { useStore } from '@nanostores/react'
import { type FormEvent, useState } from 'react'
import { useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { PawPrint } from '@/lib/icons'
import { $videoPets } from '@/store/video-pets'

import {
  type VideoPetSettings as Settings,
  VIDEO_PET_CORNERS,
  VIDEO_PET_DEFAULT_WIDTH,
  VIDEO_PET_MAX_WIDTH,
  VIDEO_PET_MIN_WIDTH,
  VIDEO_PET_PLACEMENTS,
  type VideoPet,
  type VideoPetResult
} from '../../../electron/video-pet-types'

import { SectionHeading } from './primitives'
import { VideoPetAppearanceSettings } from './video-pet-appearance-settings'
import { VideoPetCompatibilitySettings } from './video-pet-compatibility-settings'
import { VideoPetConfigurationEditor } from './video-pet-configuration-editor'
import { VideoPetHostPreferences } from './video-pet-host-preferences'
import { VideoPetLegacyImport } from './video-pet-legacy-import'
import { VideoPetMenuSettings } from './video-pet-menu-settings'
import { VideoPetNotes } from './video-pet-notes'
import { VideoPetPackEditor } from './video-pet-pack-editor'
import { VideoPetShortcutHelp } from './video-pet-shortcut-help'
import { VideoPetSpeechSettings } from './video-pet-speech-settings'
import { VideoPetStartup } from './video-pet-startup'
import { VideoPetTodos } from './video-pet-todos'
import { VideoPetWorkPreferences } from './video-pet-work-preferences'

const en = {
  title: 'Video pets',
  add: 'Import WebM',
  pack: 'Import dsh-pet pack',
  caption: 'Import a transparent WebM video or a dsh-pet pack.',
  width: 'Video frame width (px)',
  percent: 'Character width (% of Hermes window)',
  resetSize: 'Restore default size',
  environment: 'Weather',
  city: 'Weather city',
  physicsTitle: 'Motion and collisions',
  physics: {
    gravity: 'Gravity',
    restitution: 'Bounce',
    groundFriction: 'Ground friction',
    throwPower: 'Throw strength'
  },
  physicsSwitch: {
    ceilingBounce: 'Bounce at top edge',
    petCollision: 'Pet collisions',
    hapticEnabled: 'Vibrate on collision (browser)',
    tiltGravity: 'Tilt gravity (browser)',
    shakeThrow: 'Shake to throw (browser)',
    impactAnimEnabled: 'Impact animation'
  },
  target: 'Show in',
  placement: { app: 'Hermes', desktop: 'Desktop', both: 'Hermes and desktop', hidden: 'Hidden' },
  name: 'Name',
  unsupported: 'Video pet windows are currently available on Windows.',
  fixed: 'Fixed position',
  corner: 'Default corner',
  corners: {
    'top-left': 'Top left',
    'top-right': 'Top right',
    'bottom-left': 'Bottom left',
    'bottom-right': 'Bottom right'
  },
  marginX: 'Horizontal margin (px)',
  marginY: 'Vertical margin (px)',
  duplicate: 'Duplicate',
  copySuffix: ' copy',
  spring: 'Spring drag',
  confine: 'Keep throws on this display',
  workStatus: 'React to Hermes activity',
  save: 'Save',
  recall: 'Recall to screen',
  chat: 'Chat',
  remove: 'Remove',
  confirm: 'Remove this pet from Hermes?',
  empty: 'No video pets yet.'
}

const zh: typeof en = {
  title: '视频桌宠',
  add: '导入透明 WebM',
  pack: '导入 dsh-pet 角色包',
  caption: '导入透明 WebM 视频或 dsh-pet 角色包。',
  width: '视频画框宽度（像素）',
  percent: '应用内人物占屏宽上限（%）',
  resetSize: '恢复默认大小',
  environment: '天气',
  city: '天气城市',
  physicsTitle: '运动与碰撞',
  physics: { gravity: '重力', restitution: '回弹系数', groundFriction: '地面摩擦', throwPower: '抛掷力度' },
  physicsSwitch: {
    hapticEnabled: '碰撞震动（网页）',
    tiltGravity: '倾斜重力（网页）',
    shakeThrow: '摇一摇抛出（网页）',
    ceilingBounce: '顶边反弹',
    petCollision: '宠物碰撞',
    impactAnimEnabled: '碰撞动画'
  },
  target: '显示位置',
  placement: { app: 'Hermes 窗口', desktop: '桌面', both: 'Hermes 窗口和桌面', hidden: '隐藏' },
  name: '名字',
  unsupported: '视频桌宠目前支持 Windows。',
  fixed: '固定位置',
  corner: '默认角落',
  corners: { 'top-left': '左上', 'top-right': '右上', 'bottom-left': '左下', 'bottom-right': '右下' },
  marginX: '横向边距（像素）',
  marginY: '纵向边距（像素）',
  duplicate: '复制',
  copySuffix: ' 副本',
  spring: '拖动时弹簧跟手',
  confine: '抛掷限制在当前屏幕',
  workStatus: '跟随 Hermes 工作状态',
  save: '保存',
  recall: '召回到屏幕',
  chat: '对话',
  remove: '移除',
  confirm: '从 Hermes 移除这只桌宠？',
  empty: '还没有视频桌宠。'
}

function VideoPetEditor({
  pet,
  copy,
  language,
  busy,
  update,
  chat,
  recall,
  duplicate,
  remove
}: {
  pet: VideoPet
  copy: typeof en
  language: 'en' | 'zh'
  busy: boolean
  update: (patch: Partial<Settings>) => Promise<boolean>
  chat: () => void
  recall: () => void
  duplicate: () => void
  remove: () => void
}) {
  const [draft, setDraft] = useState<Partial<Settings>>({})
  const settings = { ...pet.settings, ...draft }

  function save(event: FormEvent) {
    event.preventDefault()
    void update(draft).then(saved => {
      if (saved) {
        setDraft({})
      }
    })
  }

  const clip = pet.clips.find(item => pet.cues.idle?.includes(item.name)) ?? pet.clips[0]
  const inputClass = 'w-full rounded-md border border-border bg-background p-1.5 text-sm'

  return (
    <form className="grid gap-3 rounded-lg border border-border p-3" onSubmit={save}>
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-muted-foreground">{language === 'zh' ? '快速设置' : 'Jump to'}</span>
        {(language === 'zh'
          ? ['运动与物理', '余额', '天气', '工作通知', '字体与外观', '碎碎念与语音', '右键菜单']
          : ['Motion', 'Balance', 'Weather', 'Work alerts', 'Appearance', 'Speech', 'Context menu']
        ).map((label, index) => (
          <Button
            key={label}
            onClick={event => {
              const section = event.currentTarget.form?.querySelectorAll<HTMLDetailsElement>(':scope > details')[index]

              if (section) {
                section.open = true
                section.scrollIntoView({ block: 'center' })
              }
            }}
            size="sm"
            type="button"
            variant="ghost"
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-4">
        {clip && <video autoPlay className="h-20 w-32 object-contain" loop muted playsInline src={clip.url} />}
        <label className="grid flex-1 gap-1 text-sm">
          {copy.name}
          <input
            className={inputClass}
            maxLength={120}
            onChange={event => setDraft({ ...draft, name: event.target.value })}
            required
            value={settings.name}
          />
        </label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="grid gap-1 text-sm">
          {copy.width}
          <input
            className={inputClass}
            max={VIDEO_PET_MAX_WIDTH}
            min={VIDEO_PET_MIN_WIDTH}
            onChange={event => setDraft({ ...draft, width: event.target.valueAsNumber })}
            required
            step={1}
            type="number"
            value={Number.isFinite(settings.width) ? settings.width : ''}
          />
        </label>
        <label className="grid gap-1 text-sm">
          {copy.percent}
          <input
            className={inputClass}
            min={1}
            onChange={event => setDraft({ ...draft, widthPercent: event.target.valueAsNumber })}
            required
            step="any"
            type="number"
            value={Number.isFinite(settings.widthPercent) ? settings.widthPercent : ''}
          />
        </label>
        <label className="grid gap-1 text-sm">
          {copy.target}
          <select
            className={inputClass}
            onChange={event => setDraft({ ...draft, placement: event.target.value as Settings['placement'] })}
            value={settings.placement}
          >
            {VIDEO_PET_PLACEMENTS.map(value => (
              <option key={value} value={value}>
                {copy.placement[value]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="grid gap-1 text-sm">
          {copy.corner}
          <select
            className={inputClass}
            onChange={event => setDraft({ ...draft, corner: event.target.value as Settings['corner'] })}
            value={settings.corner}
          >
            {VIDEO_PET_CORNERS.map(corner => (
              <option key={corner} value={corner}>
                {copy.corners[corner]}
              </option>
            ))}
          </select>
        </label>
        {(['marginX', 'marginY'] as const).map(field => (
          <label className="grid gap-1 text-sm" key={field}>
            {copy[field]}
            <input
              className={inputClass}
              max={3000}
              min={0}
              onChange={event => setDraft({ ...draft, [field]: event.target.valueAsNumber })}
              required
              type="number"
              value={Number.isFinite(settings[field]) ? settings[field] : ''}
            />
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          checked={settings.fixed}
          onChange={event => setDraft({ ...draft, fixed: event.target.checked })}
          type="checkbox"
        />
        {copy.fixed}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          checked={settings.workStatusEnabled}
          onChange={event => setDraft({ ...draft, workStatusEnabled: event.target.checked })}
          type="checkbox"
        />
        {copy.workStatus}
      </label>
      <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">{copy.physicsTitle}</summary>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(['gravity', 'restitution', 'groundFriction', 'throwPower'] as const).map(field => (
            <label className="grid gap-1 text-sm" key={field}>
              {copy.physics[field]}
              <input
                className={inputClass}
                min={0}
                onChange={event =>
                  setDraft({ ...draft, physics: { ...settings.physics, [field]: event.target.valueAsNumber } })
                }
                required
                step="any"
                type="number"
                value={Number.isFinite(settings.physics[field]) ? settings.physics[field] : ''}
              />
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          {(
            [
              'ceilingBounce',
              'petCollision',
              'dragSpring',
              'impactAnimEnabled',
              'confineToScreen',
              'hapticEnabled',
              'tiltGravity',
              'shakeThrow',
              'flightTilt'
            ] as const
          ).map(field => (
            <label className="flex items-center gap-2 text-sm" key={field}>
              <input
                checked={settings.physics[field]}
                onChange={event =>
                  setDraft({ ...draft, physics: { ...settings.physics, [field]: event.target.checked } })
                }
                type="checkbox"
              />
              {field === 'flightTilt'
                ? language === 'zh'
                  ? '飞行时身体倾斜'
                  : 'Tilt body during flight'
                : field === 'dragSpring'
                  ? copy.spring
                  : field === 'confineToScreen'
                    ? copy.confine
                    : copy.physicsSwitch[field]}
            </label>
          ))}
        </div>
      </details>
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">{language === 'zh' ? '余额' : 'Balance'}</summary>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            checked={settings.balanceEnabled !== false}
            onChange={event => setDraft({ ...draft, balanceEnabled: event.target.checked })}
            type="checkbox"
          />
          {language === 'zh'
            ? '显示余额播报（关闭后仍可手动查询）'
            : 'Show balance updates (manual queries remain available)'}
        </label>
        <label className="mt-3 block text-sm">
          {language === 'zh'
            ? '余额服务商 ID（留空跟随当前模型服务）'
            : 'Balance provider ID (empty follows current model provider)'}
          <input
            className={inputClass}
            onChange={event => setDraft({ ...draft, balanceProvider: event.target.value })}
            value={settings.balanceProvider ?? ''}
          />
        </label>
        <label className="mt-3 block text-sm">
          {language === 'zh' ? '余额刷新间隔（秒）' : 'Balance refresh interval (seconds)'}
          <input
            className={inputClass}
            max={2147483}
            min={1}
            onChange={event => setDraft({ ...draft, balanceIntervalSec: Number(event.target.value) })}
            type="number"
            value={settings.balanceIntervalSec ?? 1800}
          />
        </label>
      </details>
      <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">{copy.environment}</summary>
        <label className="mt-2 grid gap-1 text-sm">
          {copy.city}
          <input
            className={inputClass}
            maxLength={100}
            onChange={event => setDraft({ ...draft, environmentCity: event.target.value })}
            value={settings.environmentCity ?? ''}
          />
        </label>
      </details>
      <VideoPetHostPreferences
        language={language}
        onChange={patch => setDraft({ ...draft, ...patch })}
        value={settings}
      />
      <VideoPetWorkPreferences
        language={language}
        onChange={patch => setDraft({ ...draft, ...patch })}
        value={settings}
      />
      <VideoPetAppearanceSettings
        language={language}
        onChange={patch => setDraft({ ...draft, ...patch })}
        value={settings}
      />
      <VideoPetSpeechSettings
        language={language}
        onChange={speech => setDraft({ ...draft, speech })}
        value={settings.speech}
      />
      <VideoPetMenuSettings language={language} menu={settings.menu} onChange={menu => setDraft({ ...draft, menu })} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || Object.keys(draft).length === 0} size="sm" type="submit">
          {copy.save}
        </Button>
        <Button
          disabled={busy}
          onClick={() => setDraft({ ...draft, width: VIDEO_PET_DEFAULT_WIDTH, widthPercent: 20 })}
          size="sm"
          type="button"
          variant="outline"
        >
          {copy.resetSize}
        </Button>
        <Button disabled={busy} onClick={chat} size="sm" type="button" variant="outline">
          {copy.chat}
        </Button>
        <Button disabled={busy} onClick={recall} size="sm" type="button" variant="outline">
          {copy.recall}
        </Button>
        <Button disabled={busy} onClick={duplicate} size="sm" type="button" variant="outline">
          {copy.duplicate}
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            if (window.confirm(copy.confirm)) {
              remove()
            }
          }}
          size="sm"
          type="button"
          variant="ghost"
        >
          {copy.remove}
        </Button>
      </div>
    </form>
  )
}

export function VideoPetSettings() {
  const { locale } = useI18n()
  const [params, setParams] = useSearchParams()
  const language = locale.startsWith('zh') ? 'zh' : 'en'
  const copy = language === 'zh' ? zh : en
  const api = window.hermesDesktop?.videoPets
  const snapshot = useStore($videoPets)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [imported, setImported] = useState<{ scope: string; todos: number; notes: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!api?.available) {
    return (
      <>
        <SectionHeading icon={PawPrint} page title={copy.title} />
        <p className="text-sm text-muted-foreground">{copy.unsupported}</p>
      </>
    )
  }

  if (!snapshot) {
    return null
  }

  const { scope, pets } = snapshot
  const active = pets.find(pet => pet.id === selected) ?? pets[0]
  const kinds = [...new Set(pets.map(pet => pet.entryId ?? pet.id))]
  const currentKind = active?.entryId ?? active?.id
  const panel = params.get('panel')
  const taskId = params.get('task')

  function openPanel(panel?: 'todos' | 'notes', task?: string) {
    setParams(current => {
      const next = new URLSearchParams(current)

      if (panel) {
        next.set('panel', panel)
      } else {
        next.delete('panel')
      }

      if (task) {
        next.set('task', task)
      } else {
        next.delete('task')
      }

      return next
    })
  }

  if (panel === 'todos') {
    return (
      <VideoPetTodos
        api={api}
        close={() => openPanel()}
        focusTask={taskId}
        key={scope}
        language={language}
        openNotes={id => openPanel('notes', id)}
        scope={scope}
      />
    )
  }

  if (panel === 'notes') {
    return (
      <VideoPetNotes
        api={api}
        close={() => openPanel()}
        filterTask={taskId}
        key={scope + ':' + (taskId ?? '')}
        language={language}
        openTodos={id => openPanel('todos', id)}
        scope={scope}
      />
    )
  }

  async function importOrganizer() {
    if (!api) {
      return
    }

    setBusy(true)
    setError(null)
    setImported(null)

    try {
      const counts = await api.importOrganizer(scope)

      if (counts) {
        setImported({ scope, ...counts })
      }
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }

  async function run(operation: () => Promise<VideoPetResult>) {
    setBusy(true)
    setError(null)

    try {
      const result = await operation()

      if (!result.ok) {
        setError(result.error)
      }

      return result.ok
    } catch (failure) {
      setError(String(failure))

      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mb-6 space-y-3">
      <SectionHeading icon={PawPrint} page title={copy.title} />
      <p className="text-sm text-muted-foreground">{copy.caption}</p>
      <VideoPetShortcutHelp language={language} />
      {typeof api.startup === 'function' && (
        <VideoPetStartup api={api} key={scope} language={language} pets={pets} scope={scope} />
      )}
      <VideoPetLegacyImport api={api} key={scope} language={language} scope={scope} />
      <VideoPetCompatibilitySettings
        api={api}
        key={scope}
        language={language}
        scope={scope}
        url={snapshot.compatibilityUrl}
      />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void run(() => api.importVideo(scope))} size="sm" variant="outline">
          {copy.add}
        </Button>
        <Button disabled={busy} onClick={() => void run(() => api.importPack(scope))} size="sm" variant="outline">
          {copy.pack}
        </Button>
        <Button onClick={() => openPanel('todos')} size="sm" variant="outline">
          {language === 'zh' ? '待办事项' : 'To-do list'}
        </Button>
        <Button onClick={() => openPanel('notes')} size="sm" variant="outline">
          {language === 'zh' ? '笔记' : 'Notes'}
        </Button>
        <Button disabled={busy} onClick={() => void importOrganizer()} size="sm" variant="outline">
          {language === 'zh' ? '导入原版待办和笔记' : 'Import dsh-pet tasks and notes'}
        </Button>
      </div>
      {imported?.scope === scope && (
        <p className="text-sm text-muted-foreground" role="status">
          {language === 'zh'
            ? '已导入待办 ' + imported.todos + ' 条，笔记 ' + imported.notes + ' 篇。'
            : 'Imported ' + imported.todos + ' tasks and ' + imported.notes + ' notes.'}
        </p>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {pets.length === 0 && <p className="text-sm text-muted-foreground">{copy.empty}</p>}
      {active && (
        <div className="space-y-2 border-y border-border py-3 text-sm">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-2 text-muted-foreground">{language === 'zh' ? '种类' : 'Kind'}</span>
            {kinds.map(kind => {
              const instances = pets.filter(p => (p.entryId ?? p.id) === kind)

              return (
                <Button
                  aria-pressed={kind === currentKind}
                  key={kind}
                  onClick={() => setSelected(instances[0].id)}
                  size="sm"
                  variant={kind === currentKind ? 'secondary' : 'ghost'}
                >
                  {kind === 'main' ? (language === 'zh' ? '主角色' : 'Main') : instances[0].settings.name} ·{' '}
                  {instances.length}
                </Button>
              )
            })}
          </div>
          <div aria-label={copy.title} className="flex flex-wrap gap-1" role="tablist">
            <span className="mr-2 self-center text-muted-foreground">{language === 'zh' ? '宠物' : 'Pet'}</span>
            {pets.map(pet => (
              <Button
                aria-controls={'video-pet-config-' + pet.id}
                aria-selected={active.id === pet.id}
                id={'video-pet-tab-' + pet.id}
                key={pet.id}
                onClick={() => setSelected(pet.id)}
                role="tab"
                size="sm"
                variant={active.id === pet.id ? 'secondary' : 'ghost'}
              >
                {pet.settings.name} ({pet.settings.width}px)
              </Button>
            ))}
          </div>
        </div>
      )}
      {pets.length > 0 && <VideoPetConfigurationEditor api={api} key={scope} language={language} scope={scope} />}
      {active && (
        <VideoPetPackEditor api={api} key={scope + active.id} language={language} pet={active} scope={scope} />
      )}
      {pets.map(pet => (
        <div
          aria-labelledby={'video-pet-tab-' + pet.id}
          hidden={active?.id !== pet.id}
          id={'video-pet-config-' + pet.id}
          key={pet.id}
          role="tabpanel"
        >
          <VideoPetEditor
            busy={busy}
            chat={() => void run(() => api.openChat(scope, pet.id))}
            copy={copy}
            duplicate={() =>
              void run(() =>
                api.duplicate(scope, pet.id, pet.settings.name.slice(0, 120 - copy.copySuffix.length) + copy.copySuffix)
              )
            }
            language={language}
            pet={pet}
            recall={() => void run(() => api.recall(scope, pet.id))}
            remove={() => void run(() => api.remove(scope, pet.id))}
            update={patch => run(() => api.update(scope, pet.id, patch))}
          />
        </div>
      ))}
    </section>
  )
}
