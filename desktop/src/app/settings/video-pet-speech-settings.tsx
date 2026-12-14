import { PetModelChoices, usePetModelChoices } from './video-pet-model-choices'
import { useEffect, useRef, useState } from 'react'
import { normalizeVideoPetSpeech, type VideoPetSpeechSettings as Speech } from '../../../electron/video-pet-speech'
interface Props {
  value?: Speech
  onChange: (value: Speech) => void
  language: 'en' | 'zh'
}
const words = {
  zh: {
    title: '碎碎念、配图与语音',
    chatModel: '聊天模型（留空跟随 Hermes）',
    chatProvider: '聊天模型服务商',
    chatMemoryProvider: '记忆扩展 ID（native 为本地记忆，powercontext 为外部长期记忆）',
    chatMemoryRounds: '聊天记忆轮数（0 为不带历史）',
    chatImageEnabled: '聊天配图',
    chatImageLimit: '聊天配图数量上限（0 为全部）',
    chatAnimationEnabled: '聊天动作',
    whisperEnabled: '自动碎碎念',
    whisperImageEnabled: '碎碎念配图',
    voiceEnabled: '语音播放',
    voiceWhisperEnabled: '朗读碎碎念',
    voiceTodoEnabled: '朗读待办提醒',
    whisperPrompt: '碎碎念提示词',
    whisperModel: '碎碎念模型（留空跟随 Hermes）',
    whisperProvider: '模型服务商（留空跟随 Hermes）',
    voiceName: '音色 ID（留空使用 Hermes 设置）',
    speechProvider: '识别服务 ID（hermes 或已加载扩展）',
    whisperIntervalSec: '碎碎念间隔（秒）',
    sleepTalkIntervalSec: '梦话间隔（秒）',
    voiceNotifyEnabled: '朗读工作通知',
    sleepStartTexts: '入睡台词（每行一句）',
    sleepEndTexts: '醒来台词（每行一句）',
    sleepRefuseTexts: '拒绝打扰台词（每行一句）',
    voiceVolume: '音量（0–1）'
  },
  en: {
    title: 'Whispers, images and voice',
    chatModel: 'Chat model (empty: Hermes default)',
    chatProvider: 'Chat model provider',
    chatMemoryProvider: 'Memory provider (native: local history)',
    chatMemoryRounds: 'Memory rounds (0: no history)',
    chatImageEnabled: 'Chat images',
    chatImageLimit: 'Chat image limit (0: all)',
    chatAnimationEnabled: 'Chat animations',
    whisperEnabled: 'Automatic whispers',
    whisperImageEnabled: 'Whisper images',
    voiceEnabled: 'Voice playback',
    voiceWhisperEnabled: 'Read whispers aloud',
    voiceTodoEnabled: 'Read task reminders aloud',
    whisperPrompt: 'Whisper prompt',
    whisperModel: 'Whisper model (empty: Hermes default)',
    whisperProvider: 'Model provider (empty: Hermes default)',
    voiceName: 'Voice ID (empty: Hermes default)',
    speechProvider: 'Transcription provider (hermes or loaded extension)',
    whisperIntervalSec: 'Whisper interval (seconds)',
    sleepTalkIntervalSec: 'Dream interval (seconds)',
    voiceNotifyEnabled: 'Read work notifications aloud',
    sleepStartTexts: 'Falling asleep (one phrase per line)',
    sleepEndTexts: 'Waking up (one phrase per line)',
    sleepRefuseTexts: 'Do not disturb (one phrase per line)',
    voiceVolume: 'Volume (0–1)'
  }
}
interface TextPoolProps {
  value: string[]
  label: string
  onChange: (value: string[]) => void
}
function TextPool({ value, label, onChange }: TextPoolProps) {
  const joined = value.join('\n')
  const [draft, setDraft] = useState(joined)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setDraft(joined)
  }, [joined])
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <textarea
        className="w-full rounded-md border border-border bg-background p-1.5 text-sm"
        rows={3}
        value={draft}
        onFocus={() => {
          focused.current = true
        }}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => {
          focused.current = false
          onChange(draft.split('\n'))
        }}
      />
    </label>
  )
}
export function VideoPetSpeechSettings({ value, onChange, language }: Props) {
  const catalog = usePetModelChoices()
  const settings = normalizeVideoPetSpeech(value)
  const text = words[language]
  const fieldClass = 'w-full rounded-md border border-border bg-background p-1.5 text-sm'
  return (
    <details className="rounded-md border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">{text.title}</summary>
      <div className="mt-2 grid gap-2">
        {(
          [
            'whisperEnabled',
            'whisperImageEnabled',
            'chatImageEnabled',
            'chatAnimationEnabled',
            'voiceEnabled',
            'voiceWhisperEnabled',
            'voiceTodoEnabled',
            'voiceNotifyEnabled'
          ] as const
        ).map(key => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings[key]}
              onChange={event => onChange({ ...settings, [key]: event.target.checked })}
            />
            {text[key]}
          </label>
        ))}
        {(['whisperPrompt', 'chatMemoryProvider', 'voiceName', 'speechProvider'] as const).map(key => (
          <label key={key} className="grid gap-1 text-sm">
            {text[key]}
            <textarea
              rows={key === 'whisperPrompt' ? 3 : 1}
              className={fieldClass}
              value={settings[key]}
              onChange={event => onChange({ ...settings, [key]: event.target.value })}
            />
          </label>
        ))}
        {settings.chatMemoryProvider === 'powercontext' && (
          <fieldset className="grid gap-2 rounded-md border border-border p-2">
            <legend className="text-sm">PowerContext</legend>
            <label className="grid gap-1 text-sm">
              {language === 'zh' ? '服务地址' : 'Service endpoint'}
              <input
                className={fieldClass}
                value={settings.memoryEndpoint}
                onChange={event => onChange({ ...settings, memoryEndpoint: event.target.value })}
              />
            </label>
            <label className="grid gap-1 text-sm">
              {language === 'zh' ? '访问令牌（未开启认证时留空）' : 'Access token (empty without authentication)'}
              <input
                className={fieldClass}
                type="password"
                autoComplete="off"
                value={settings.memoryToken}
                onChange={event => onChange({ ...settings, memoryToken: event.target.value })}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={settings.memoryOptimizeQuery}
                onChange={event => onChange({ ...settings, memoryOptimizeQuery: event.target.checked })}
              />
              {language === 'zh' ? '结合最近两轮对话改写检索查询' : 'Rewrite queries using the last two rounds'}
            </label>
          </fieldset>
        )}
        {catalog.status !== 'ready' && (
          <div role="status" className="text-sm text-muted-foreground">
            {
              {
                loading: language === 'zh' ? '正在加载模型列表…' : 'Loading models…',
                empty:
                  language === 'zh'
                    ? '暂无可用模型，可手动填写模型 ID。'
                    : 'No models available. You can enter a model ID.',
                error:
                  language === 'zh'
                    ? '模型列表加载失败，已有配置仍保留。'
                    : 'Model list failed to load. Your settings are preserved.',
                unavailable: language === 'zh' ? '连接 Hermes 后可加载模型列表。' : 'Connect to Hermes to load models.'
              }[catalog.status]
            }
            {catalog.status === 'error' && (
              <button type="button" className="ml-2 underline" onClick={catalog.retry}>
                {language === 'zh' ? '重试' : 'Retry'}
              </button>
            )}
          </div>
        )}
        <PetModelChoices
          catalog={catalog}
          provider={settings.whisperProvider}
          model={settings.whisperModel}
          providerLabel={text.whisperProvider}
          modelLabel={text.whisperModel}
          onChange={(whisperProvider, whisperModel) => onChange({ ...settings, whisperProvider, whisperModel })}
        />
        <PetModelChoices
          catalog={catalog}
          provider={settings.chatProvider}
          model={settings.chatModel}
          providerLabel={text.chatProvider}
          modelLabel={text.chatModel}
          onChange={(chatProvider, chatModel) => onChange({ ...settings, chatProvider, chatModel })}
        />
        {(['sleepStartTexts', 'sleepEndTexts', 'sleepRefuseTexts'] as const).map(key => (
          <TextPool
            key={key}
            value={settings[key]}
            label={text[key]}
            onChange={value => onChange({ ...settings, [key]: value })}
          />
        ))}
        {(
          ['whisperIntervalSec', 'sleepTalkIntervalSec', 'chatMemoryRounds', 'chatImageLimit', 'voiceVolume'] as const
        ).map(key => (
          <label key={key} className="grid gap-1 text-sm">
            {text[key]}
            <input
              className={fieldClass}
              type="number"
              min={key === 'whisperIntervalSec' || key === 'sleepTalkIntervalSec' ? 1 : 0}
              max={
                key === 'voiceVolume' ? 1 : key === 'chatMemoryRounds' ? 200 : key === 'chatImageLimit' ? 1000 : 2147483
              }
              step={key === 'voiceVolume' ? 0.1 : 1}
              value={settings[key]}
              onChange={event => onChange(normalizeVideoPetSpeech({ ...settings, [key]: event.target.valueAsNumber }))}
            />
          </label>
        ))}
      </div>
    </details>
  )
}
