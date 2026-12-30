/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { Portal } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import './AccountTestModal.css'
import { useClipboard } from '@/hooks/useClipboard'
import { buildApiUrl } from '@/api/client'
import { ADMIN_UI_REQUEST_HEADER } from '@/api/adminUIRequest'
import { adminAPI } from '@/api/admin'
import type { Account, ClaudeModel } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import TextArea from '@/components/common/TextArea'
import { readSSEBody } from '@/lib/sse'

interface OutputLine {
  text: string
  class: string
}

interface PreviewMedia {
  url: string
  mimeType?: string
}

interface Props {
  show: boolean
  account: Account | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

type TestStatus = 'idle' | 'connecting' | 'success' | 'error'
type GrokTestMode = 'text' | 'image' | 'video' | 'search' | 'tts' | 'stt' | 'realtime'

const prioritizedGeminiModels = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3-flash-preview', 'gemini-3-pro-preview', 'gemini-2.0-flash']

function sortTestModels(models: ClaudeModel[]): ClaudeModel[] {
  const priorityMap = new Map(prioritizedGeminiModels.map((id, index) => [id, index]))

  return [...models].sort((a, b) => {
    const aPriority = priorityMap.get(a.id) ?? Number.MAX_SAFE_INTEGER
    const bPriority = priorityMap.get(b.id) ?? Number.MAX_SAFE_INTEGER
    if (aPriority !== bPriority) return aPriority - bPriority
    return 0
  })
}

function isGrokImageModel(id: string): boolean {
  const modelID = id.toLowerCase()
  return (
    modelID === 'grok-imagine' ||
    modelID === 'grok-imagine-edit' ||
    modelID.startsWith('grok-imagine-image')
  )
}

function isGrokVideoModel(id: string): boolean {
  const modelID = id.toLowerCase()
  return modelID.startsWith('grok-imagine-video') || modelID.startsWith('grok-video')
}

function isGrokTextModel(id: string): boolean {
  return !isGrokImageModel(id) && !isGrokVideoModel(id)
}

function supportsImageTestFor(account: Account | null | undefined, grokMode: string, modelId: string): boolean {
  const modelID = modelId.toLowerCase()
  const platform = account?.platform
  const gemini = modelID.startsWith('gemini-') && modelID.includes('-image') && (platform === 'gemini' || platform === 'antigravity')
  const openai = modelID.startsWith('gpt-image-') && platform === 'openai'
  const grok = platform === 'grok' && grokMode === 'image'
  return gemini || openai || grok
}

function supportsPromptInputFor(account: Account | null | undefined, grokMode: string, modelId: string): boolean {
  if (account?.platform !== 'grok') {
    return supportsImageTestFor(account, grokMode, modelId)
  }
  return (
    grokMode === 'image' ||
    grokMode === 'video' ||
    grokMode === 'search' ||
    grokMode === 'tts'
  )
}

function modelOptionsForModeList(models: ClaudeModel[], isGrok: boolean, mode: string): { value: string; label: string }[] {
  let list = models
  if (isGrok) {
    if (mode === 'image') list = list.filter((m) => isGrokImageModel(m.id))
    else if (mode === 'video') list = list.filter((m) => isGrokVideoModel(m.id))
    else if (mode === 'text') list = list.filter((m) => isGrokTextModel(m.id))
    else list = []
  }
  return list.map(model => ({ value: model.id, label: model.display_name }))
}

export default function AccountTestModal(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const { copyToClipboard } = useClipboard()

  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const terminalRef = useRef<HTMLElement | null>(null)
  const [status, setStatus] = useState<TestStatus>('idle')
  const [outputLines, setOutputLines] = useState<OutputLine[]>([])
  const outputLinesRef = useRef<OutputLine[]>([])
  const [streamingContent, setStreamingContent] = useState('')
  const streamingContentRef = useRef('')
  const [errorMessage, setErrorMessage] = useState('')
  const [availableModels, setAvailableModels] = useState<ClaudeModel[]>([])
  const availableModelsRef = useRef<ClaudeModel[]>([])
  const [selectedModelId, setSelectedModelId] = useState('')
  const selectedModelIdRef = useRef('')
  const [testPrompt, setTestPrompt] = useState('')
  const testPromptRef = useRef('')
  const [loadingModels, setLoadingModels] = useState(false)
  const abortControllerRef = useRef<AbortController | null>(null)
  const [generatedImages, setGeneratedImages] = useState<PreviewMedia[]>([])
  const generatedImagesRef = useRef<PreviewMedia[]>([])
  const [generatedAudios, setGeneratedAudios] = useState<PreviewMedia[]>([])
  const generatedAudiosRef = useRef<PreviewMedia[]>([])
  const [generatedVideos, setGeneratedVideos] = useState<PreviewMedia[]>([])
  const generatedVideosRef = useRef<PreviewMedia[]>([])
  const [previewImageUrl, setPreviewImageUrl] = useState('')
  const [testMode, setTestMode] = useState<'default' | 'compact'>('default')
  const [grokTestMode, setGrokTestMode] = useState<GrokTestMode>('text')
  const grokTestModeRef = useRef<GrokTestMode>('text')
  const [uploadImageDataURL, setUploadImageDataURL] = useState('')
  const uploadImageDataURLRef = useRef('')
  const [uploadImagePreview, setUploadImagePreview] = useState('')
  const uploadImagePreviewRef = useRef('')
  const [uploadImageName, setUploadImageName] = useState('')
  const uploadImageNameRef = useRef('')
  const [uploadAudioDataURL, setUploadAudioDataURL] = useState('')
  const uploadAudioDataURLRef = useRef('')
  const [uploadAudioName, setUploadAudioName] = useState('')
  const uploadAudioNameRef = useRef('')
  const imageFileInput = useRef<HTMLInputElement | null>(null)
  const audioFileInput = useRef<HTMLInputElement | null>(null)

  const isOpenAIAccount = props.account?.platform === 'openai'
  const isGrokAccount = props.account?.platform === 'grok'
  const openAITestModeOptions = [
    { value: 'default', label: t('admin.accounts.openai.testModeDefault') },
    { value: 'compact', label: t('admin.accounts.openai.testModeCompact') }
  ]
  const grokTestModeOptions = [
    { value: 'text', label: t('admin.accounts.grok.testModeText') },
    { value: 'image', label: t('admin.accounts.grok.testModeImage') },
    { value: 'video', label: t('admin.accounts.grok.testModeVideo') },
    { value: 'search', label: t('admin.accounts.grok.testModeSearch') },
    { value: 'tts', label: t('admin.accounts.grok.testModeTTS') },
    { value: 'stt', label: t('admin.accounts.grok.testModeSTT') },
    { value: 'realtime', label: t('admin.accounts.grok.testModeRealtime') }
  ]

  const supportsGeminiImageTest = (() => {
    const modelID = selectedModelId.toLowerCase()
    if (!modelID.startsWith('gemini-') || !modelID.includes('-image')) return false

    return props.account?.platform === 'gemini' || props.account?.platform === 'antigravity'
  })()

  const supportsOpenAIImageTest = (() => {
    const modelID = selectedModelId.toLowerCase()
    if (!modelID.startsWith('gpt-image-')) return false
    return props.account?.platform === 'openai'
  })()

  const supportsGrokImageTest = isGrokAccount && grokTestMode === 'image'
  const supportsGrokVideoTest = isGrokAccount && grokTestMode === 'video'

  const supportsImageTest = supportsGeminiImageTest || supportsOpenAIImageTest || supportsGrokImageTest

  // Model select only when the mode needs a model.
  const showModelSelect = (() => {
    if (!isGrokAccount) return true
    return grokTestMode === 'text' || grokTestMode === 'image' || grokTestMode === 'video'
  })()

  const modelOptionsForMode = modelOptionsForModeList(availableModels, isGrokAccount, grokTestMode)

  const supportsPromptInput = supportsPromptInputFor(props.account, grokTestMode, selectedModelId)

  const supportsImageUpload = isGrokAccount && (grokTestMode === 'image' || grokTestMode === 'video')
  const supportsAudioUpload = isGrokAccount && grokTestMode === 'stt'
  const imageUploadLabel = grokTestMode === 'video'
    ? t('admin.accounts.grok.videoFirstFrameLabel')
    : t('admin.accounts.grok.imageUploadLabel')

  const imageUploadHint = grokTestMode === 'video'
    ? t('admin.accounts.grok.videoFirstFrameHint')
    : t('admin.accounts.grok.imageUploadHint')

  const readFileAsDataURL = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error(tRef.current('admin.accounts.grok.fileReadFailed')))
      reader.readAsDataURL(file)
    })

  const onImageFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) {
      uploadImageDataURLRef.current = ''
      uploadImagePreviewRef.current = ''
      uploadImageNameRef.current = ''
      setUploadImageDataURL('')
      setUploadImagePreview('')
      setUploadImageName('')
      return
    }
    if (file.size > 6 * 1024 * 1024) {
      setErrorMessage(tRef.current('admin.accounts.grok.mediaTooLarge'))
      setStatus('error')
      input.value = ''
      return
    }
    try {
      const dataURL = await readFileAsDataURL(file)
      uploadImageDataURLRef.current = dataURL
      uploadImagePreviewRef.current = dataURL
      uploadImageNameRef.current = file.name
      setUploadImageDataURL(dataURL)
      setUploadImagePreview(dataURL)
      setUploadImageName(file.name)
    } catch {
      uploadImageDataURLRef.current = ''
      uploadImagePreviewRef.current = ''
      uploadImageNameRef.current = ''
      setUploadImageDataURL('')
      setUploadImagePreview('')
      setUploadImageName('')
      setErrorMessage(tRef.current('admin.accounts.grok.fileReadFailed'))
      setStatus('error')
    }
  }

  const onAudioFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) {
      uploadAudioDataURLRef.current = ''
      uploadAudioNameRef.current = ''
      setUploadAudioDataURL('')
      setUploadAudioName('')
      return
    }
    if (file.size > 6 * 1024 * 1024) {
      setErrorMessage(tRef.current('admin.accounts.grok.mediaTooLarge'))
      setStatus('error')
      input.value = ''
      return
    }
    try {
      const dataURL = await readFileAsDataURL(file)
      uploadAudioDataURLRef.current = dataURL
      uploadAudioNameRef.current = file.name
      setUploadAudioDataURL(dataURL)
      setUploadAudioName(file.name)
    } catch {
      uploadAudioDataURLRef.current = ''
      uploadAudioNameRef.current = ''
      setUploadAudioDataURL('')
      setUploadAudioName('')
      setErrorMessage(tRef.current('admin.accounts.grok.fileReadFailed'))
      setStatus('error')
    }
  }

  const clearMediaUploads = () => {
    uploadImageDataURLRef.current = ''
    uploadImagePreviewRef.current = ''
    uploadImageNameRef.current = ''
    uploadAudioDataURLRef.current = ''
    uploadAudioNameRef.current = ''
    setUploadImageDataURL('')
    setUploadImagePreview('')
    setUploadImageName('')
    setUploadAudioDataURL('')
    setUploadAudioName('')
    if (imageFileInput.current) imageFileInput.current.value = ''
    if (audioFileInput.current) audioFileInput.current.value = ''
  }

  const promptInputLabel = (() => {
    if (supportsGrokVideoTest || grokTestMode === 'video') {
      return t('admin.accounts.videoPromptLabel')
    }
    if (supportsImageTest || grokTestMode === 'image') {
      return t('admin.accounts.imagePromptLabel')
    }
    if (grokTestMode === 'search') {
      return t('admin.accounts.grok.searchQueryLabel')
    }
    if (grokTestMode === 'tts') {
      return t('admin.accounts.grok.ttsTextLabel')
    }
    return t('admin.accounts.imagePromptLabel')
  })()

  const promptInputPlaceholder = (() => {
    if (grokTestMode === 'video') {
      return t('admin.accounts.videoPromptPlaceholder')
    }
    if (grokTestMode === 'image' || supportsImageTest) {
      return t('admin.accounts.imagePromptPlaceholder')
    }
    if (grokTestMode === 'search') {
      return t('admin.accounts.grok.searchQueryPlaceholder')
    }
    if (grokTestMode === 'tts') {
      return t('admin.accounts.grok.ttsTextPlaceholder')
    }
    return ''
  })()

  const promptInputHint = (() => {
    if (grokTestMode === 'video') {
      return t('admin.accounts.videoTestHint')
    }
    if (grokTestMode === 'image' || supportsImageTest) {
      return t('admin.accounts.imageTestHint')
    }
    if (grokTestMode === 'search') {
      return t('admin.accounts.grok.searchTestHint')
    }
    if (grokTestMode === 'tts') {
      return t('admin.accounts.grok.ttsTestHint')
    }
    if (grokTestMode === 'stt') {
      return t('admin.accounts.grok.sttTestHint')
    }
    if (grokTestMode === 'realtime') {
      return t('admin.accounts.grok.realtimeTestHint')
    }
    return ''
  })()

  const testModeSummary = (() => {
    if (isGrokAccount) {
      switch (grokTestMode) {
        case 'video':
          return t('admin.accounts.videoTestMode')
        case 'image':
          return t('admin.accounts.imageTestMode')
        case 'search':
          return t('admin.accounts.grok.searchTestMode')
        case 'tts':
          return t('admin.accounts.grok.ttsTestMode')
        case 'stt':
          return t('admin.accounts.grok.sttTestMode')
        case 'realtime':
          return t('admin.accounts.grok.realtimeTestMode')
        default:
          return t('admin.accounts.grok.textTestMode')
      }
    }
    if (supportsImageTest) return t('admin.accounts.imageTestMode')
    return t('admin.accounts.testPrompt')
  })()

  const canStartTest = (() => {
    if (status === 'connecting') return false
    if (isGrokAccount) {
      if (
        grokTestMode === 'search' ||
        grokTestMode === 'tts' ||
        grokTestMode === 'stt' ||
        grokTestMode === 'realtime'
      ) {
        return true // standalone modes (prompt/model optional)
      }
      return Boolean(selectedModelId)
    }
    return Boolean(selectedModelId)
  })()

  // Load available models when modal opens
  const applyDefaultPromptForMode = () => {
    const account = propsRef.current.account
    const mode = grokTestModeRef.current
    const modelId = selectedModelIdRef.current
    if (!supportsPromptInputFor(account, mode, modelId)) return
    if (testPromptRef.current.trim()) return
    let prompt = ''
    if (mode === 'video') {
      prompt = tRef.current('admin.accounts.videoPromptDefault')
    } else if (mode === 'image' || supportsImageTestFor(account, mode, modelId)) {
      prompt = tRef.current('admin.accounts.imagePromptDefault')
    } else if (mode === 'search') {
      prompt = tRef.current('admin.accounts.grok.searchQueryDefault')
    } else if (mode === 'tts') {
      prompt = tRef.current('admin.accounts.grok.ttsTextDefault')
    }
    if (prompt) {
      testPromptRef.current = prompt
      setTestPrompt(prompt)
    }
  }

  const pickDefaultModelForMode = () => {
    const isGrok = propsRef.current.account?.platform === 'grok'
    const mode = grokTestModeRef.current
    const opts = modelOptionsForModeList(availableModelsRef.current, isGrok, mode)
    if (!opts.length) {
      selectedModelIdRef.current = ''
      setSelectedModelId('')
      return
    }
    if (opts.some((m) => m.value === selectedModelIdRef.current)) return
    if (mode === 'text') {
      const preferred =
        opts.find((m) => m.value.includes('grok-4.5')) ||
        opts.find((m) => m.value === 'grok') ||
        opts[0]
      selectedModelIdRef.current = preferred.value
      setSelectedModelId(preferred.value)
      return
    }
    selectedModelIdRef.current = opts[0].value
    setSelectedModelId(opts[0].value)
  }

  const loadAvailableModels = async () => {
    const account = propsRef.current.account
    if (!account) return

    setLoadingModels(true)
    selectedModelIdRef.current = '' // Reset selection before loading
    setSelectedModelId('')
    try {
      const models = await adminAPI.accounts.getAvailableModels(account.id)
      const nextModels = account.platform === 'gemini' || account.platform === 'antigravity'
        ? sortTestModels(models)
        : models
      availableModelsRef.current = nextModels
      setAvailableModels(nextModels)
      // Default selection by platform
      if (nextModels.length > 0) {
        let defaultId: string
        if (account.platform === 'gemini') {
          defaultId = nextModels[0].id
        } else if (account.platform === 'openai') {
          const stableOpenAIModel = nextModels.find((m) => m.id === 'gpt-5.6-sol')
          defaultId = stableOpenAIModel?.id || nextModels[0].id
        } else {
          // Try to select Sonnet as default, otherwise use first model
          const sonnetModel = nextModels.find((m) => m.id.includes('sonnet'))
          defaultId = sonnetModel?.id || nextModels[0].id
        }
        selectedModelIdRef.current = defaultId
        setSelectedModelId(defaultId)
      }
    } catch (error) {
      console.error('Failed to load available models:', error)
      // Fallback to empty list
      availableModelsRef.current = []
      setAvailableModels([])
      selectedModelIdRef.current = ''
      setSelectedModelId('')
    } finally {
      setLoadingModels(false)
    }
  }

  const resetState = () => {
    setStatus('idle')
    outputLinesRef.current = []
    setOutputLines([])
    streamingContentRef.current = ''
    setStreamingContent('')
    setErrorMessage('')
    generatedImagesRef.current = []
    setGeneratedImages([])
    generatedAudiosRef.current = []
    setGeneratedAudios([])
    generatedVideosRef.current = []
    setGeneratedVideos([])
    setPreviewImageUrl('')
  }

  const handleClose = () => {
    abortStream()
    emit('close')
  }

  const abortStream = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
  }
  useEffect(() => () => abortStream(), [])

  const addLine = (text: string, className: string = 'text-gray-300') => {
    outputLinesRef.current = [...outputLinesRef.current, { text, class: className }]
    setOutputLines(outputLinesRef.current)
    scrollToBottom()
  }

  const scrollToBottom = () => {
    queueMicrotask(() => {
      if (terminalRef.current) {
        terminalRef.current.scrollTop = terminalRef.current.scrollHeight
      }
    })
  }

  const startTest = async () => {
    if (!props.account || !canStartTest || abortControllerRef.current) return

    resetState()
    setStatus('connecting')
    addLine(t('admin.accounts.startingTestForAccount', { name: props.account.name }), 'text-blue-400')
    addLine(t('admin.accounts.testAccountTypeLabel', { type: props.account.type }), 'text-gray-400')
    if (isGrokAccount) {
      const modeLabel =
        grokTestModeOptions.find((o) => o.value === grokTestMode)?.label || grokTestMode
      addLine(t('admin.accounts.grok.selectedTestMode', { mode: modeLabel }), 'text-gray-400')
    }
    addLine('', 'text-gray-300')

    abortStream()

    const controller = new AbortController()
    abortControllerRef.current = controller

    try {
      const requestBody: {
        model_id: string
        prompt: string
        mode?: string
        image_data_url?: string
        audio_data_url?: string
      } = {
        model_id: showModelSelect ? selectedModelId : '',
        prompt: supportsPromptInput ? testPrompt.trim() : ''
      }
      if (isOpenAIAccount) {
        requestBody.mode = testMode
      }
      if (isGrokAccount) {
        // Always send explicit Grok mode. search/tts/stt/realtime are standalone
        // endpoints (no free-form model select). text/image/video use optional model.
        requestBody.mode = grokTestMode
        if (
          grokTestMode === 'search' ||
          grokTestMode === 'tts' ||
          grokTestMode === 'stt' ||
          grokTestMode === 'realtime'
        ) {
          requestBody.model_id = ''
        }
        if (uploadImageDataURLRef.current && (grokTestMode === 'image' || grokTestMode === 'video')) {
          requestBody.image_data_url = uploadImageDataURLRef.current
        }
        if (uploadAudioDataURLRef.current && grokTestMode === 'stt') {
          requestBody.audio_data_url = uploadAudioDataURLRef.current
        }
      }

      // Use the configured API base; EventSource does not support POST.
      const url = buildApiUrl(`/admin/accounts/${props.account.id}/test`)

      // Use fetch with streaming for SSE since EventSource doesn't support POST
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${localStorage.getItem('auth_token')}`,
          'Content-Type': 'application/json',
          [ADMIN_UI_REQUEST_HEADER]: '1'
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal
      })

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }

      if (!response.body) {
        throw new Error(t('admin.accounts.grok.noResponseBody'))
      }

      await readSSEBody(response, ({ data }) => {
        const jsonStr = data.trim()
        if (!jsonStr) return
        try {
          handleEvent(JSON.parse(jsonStr))
        } catch (error) {
          console.error('Failed to parse SSE event:', error)
        }
      }, controller.signal)
      if (abortControllerRef.current === controller) abortControllerRef.current = null
    } catch (error: unknown) {
      if (abortControllerRef.current !== controller) return
      if (error instanceof DOMException && error.name === 'AbortError') {
        setStatus('idle')
        return
      }
      setStatus('error')
      const msg = error instanceof Error ? error.message : t('common.unknownError')
      setErrorMessage(msg)
      addLine(t('admin.accounts.errorPrefix', { message: msg }), 'text-red-400')
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null
    }
  }

  const handleEvent = (event: {
    type: string
    text?: string
    model?: string
    success?: boolean
    error?: string
    image_url?: string
    audio_url?: string
    video_url?: string
    mime_type?: string
  }) => {
    switch (event.type) {
      case 'test_start':
        addLine(t('admin.accounts.connectedToApi'), 'text-green-400')
        if (event.model) {
          addLine(t('admin.accounts.usingModel', { model: event.model }), 'text-cyan-400')
        }
        addLine(
          isGrokAccount
            ? grokTestMode === 'video'
              ? t('admin.accounts.sendingVideoRequest')
              : grokTestMode === 'image'
                ? t('admin.accounts.sendingImageRequest')
                : grokTestMode === 'search'
                  ? t('admin.accounts.grok.sendingSearchRequest')
                  : grokTestMode === 'tts'
                    ? t('admin.accounts.grok.sendingTTSRequest')
                    : grokTestMode === 'stt'
                      ? t('admin.accounts.grok.sendingSTTRequest')
                      : grokTestMode === 'realtime'
                        ? t('admin.accounts.grok.sendingRealtimeRequest')
                        : t('admin.accounts.sendingTestMessage')
            : supportsImageTest
              ? t('admin.accounts.sendingImageRequest')
              : t('admin.accounts.sendingTestMessage'),
          'text-gray-400'
        )
        addLine('', 'text-gray-300')
        addLine(t('admin.accounts.response'), 'text-yellow-400')
        break

      case 'content':
        if (event.text) {
          streamingContentRef.current += event.text
          setStreamingContent(streamingContentRef.current)
          scrollToBottom()
        }
        break

      case 'image':
        if (event.image_url) {
          generatedImagesRef.current = [...generatedImagesRef.current, {
            url: event.image_url,
            mimeType: event.mime_type
          }]
          setGeneratedImages(generatedImagesRef.current)
          addLine(t('admin.accounts.imageReceived', { count: generatedImagesRef.current.length }), 'text-purple-300')
        }
        break

      case 'audio':
        if (event.audio_url) {
          generatedAudiosRef.current = [...generatedAudiosRef.current, {
            url: event.audio_url,
            mimeType: event.mime_type
          }]
          setGeneratedAudios(generatedAudiosRef.current)
          addLine(t('admin.accounts.audioReceived', { count: generatedAudiosRef.current.length }), 'text-purple-300')
        }
        break

      case 'video':
        if (event.video_url) {
          generatedVideosRef.current = [...generatedVideosRef.current, {
            url: event.video_url,
            mimeType: event.mime_type
          }]
          setGeneratedVideos(generatedVideosRef.current)
          addLine(t('admin.accounts.videoReceived', { count: generatedVideosRef.current.length }), 'text-purple-300')
        }
        break

      case 'status':
        if (event.text) {
          addLine(event.text, 'text-cyan-300')
        }
        break

      case 'test_complete':
        // Move streaming content to output lines
        if (streamingContentRef.current) {
          addLine(streamingContentRef.current, 'text-green-300')
          streamingContentRef.current = ''
          setStreamingContent('')
        }
        if (event.success) {
          setStatus('success')
        } else {
          setStatus('error')
          setErrorMessage(event.error || t('admin.accounts.testFailed'))
        }
        break

      case 'error':
        setStatus('error')
        setErrorMessage(event.error || t('common.unknownError'))
        if (streamingContentRef.current) {
          addLine(streamingContentRef.current, 'text-green-300')
          streamingContentRef.current = ''
          setStreamingContent('')
        }
        break
    }
  }

  const copyOutput = () => {
    const text = outputLines.map((l) => l.text).join('\n')
    void copyToClipboard(text, t('admin.accounts.outputCopied'))
  }

  const previousShow = useRef(props.show)
  useEffect(() => {
    const prev = previousShow.current
    previousShow.current = props.show
    if (prev === props.show) return
    if (props.show && props.account) {
      testPromptRef.current = ''
      setTestPrompt('')
      setTestMode('default')
      grokTestModeRef.current = 'text'
      setGrokTestMode('text')
      resetState()
      void (async () => {
        await loadAvailableModels()
        pickDefaultModelForMode()
        applyDefaultPromptForMode()
      })()
    } else {
      abortStream()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  const previousGrokTestMode = useRef(grokTestMode)
  useEffect(() => {
    const prev = previousGrokTestMode.current
    previousGrokTestMode.current = grokTestMode
    if (prev === grokTestMode) return
    if (!isGrokAccount) return
    testPromptRef.current = ''
    setTestPrompt('')
    clearMediaUploads()
    pickDefaultModelForMode()
    applyDefaultPromptForMode()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grokTestMode])

  const changeGrokTestMode = (value: GrokTestMode) => {
    grokTestModeRef.current = value
    setGrokTestMode(value)
  }

  const changeSelectedModel = (value: string) => {
    selectedModelIdRef.current = value
    setSelectedModelId(value)
  }

  const changeTestPrompt = (value: string) => {
    testPromptRef.current = value
    setTestPrompt(value)
  }

  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.testAccountConnection')}
              width="normal"
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="rounded-lg px-4 py-2 text-sm font-medium transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
                    onClick={handleClose}>{t('common.close')}</button>
                  <button className={cls([
                  'flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                  !canStartTest
                    ? 'cursor-not-allowed bg-primary-400 text-white'
                    : status === 'success'
                      ? 'bg-green-500 text-white hover:bg-green-600'
                      : status === 'error'
                        ? 'bg-orange-500 text-white hover:bg-orange-600'
                        : 'bg-primary-500 text-white hover:bg-primary-600'
                ])}
                    onClick={startTest}
                    disabled={!canStartTest}>
                    {status === 'connecting' ? <Icon className="animate-spin" name="refresh" size="sm" strokeWidth={2} /> : status === 'idle' ? <Icon name="play" size="sm" strokeWidth={2} /> : <Icon name="refresh" size="sm" strokeWidth={2} />}
                    <span>
                      {status === 'connecting'
                      ? t('admin.accounts.testing')
                      : status === 'idle'
                        ? t('admin.accounts.startTest')
                        : t('admin.accounts.retry')}
                    </span>
                  </button>
                </div></Fragment>}>
              <div className="space-y-4">
                {props.account ? <div className="surface-subcard flex items-center justify-between p-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-linear-to-br from-primary-500 to-primary-600"><Icon className="text-white" name="play" size="md" strokeWidth={2} /></div>
                      <div>
                        <div className="font-semibold text-gray-900 dark:text-gray-100">{props.account.name}</div>
                        <div className="flex items-center gap-1.5 text-xs surface-muted">
                          <span className="rounded surface-inset px-1.5 py-0.5 text-[10px] font-medium uppercase">{props.account.type}</span>
                          <span>{t('admin.accounts.account')}</span>
                        </div>
                      </div>
                    </div>
                    <span className={cls([
                  'rounded-md px-2.5 py-1 text-xs font-semibold',
                  props.account.status === 'active'
                    ? 'bg-green-100/[0.15] text-green-700 dark:bg-green-500/20 dark:text-green-400'
                    : 'surface-inset surface-muted'
                ])}>{props.account.status}</span>
                  </div> : null}
                {isGrokAccount ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.grok.testMode')}</label>
                    <Select options={grokTestModeOptions}
                      disabled={status === 'connecting'}
                      value={grokTestMode}
                      onChange={(v: any) => { changeGrokTestMode(v) }} />
                    <p className="text-xs surface-muted">{t('admin.accounts.grok.testModeHint')}</p>
                  </div> : null}
                {showModelSelect ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.selectTestModel')}</label>
                    <Select options={modelOptionsForMode}
                      disabled={loadingModels || status === 'connecting'}
                      placeholder={loadingModels ? t('common.loading') + '...' : t('admin.accounts.selectTestModel')}
                      value={selectedModelId}
                      onChange={(v: any) => { changeSelectedModel(v) }} />
                  </div> : null}
                {isOpenAIAccount ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.openai.testMode')}</label>
                    <Select options={openAITestModeOptions}
                      disabled={status === 'connecting'}
                      value={testMode}
                      onChange={(v: any) => { setTestMode(v) }} />
                  </div> : null}
                {supportsPromptInput ? <div className="space-y-1.5">
                    <TextArea label={promptInputLabel}
                      placeholder={promptInputPlaceholder}
                      hint={promptInputHint}
                      disabled={status === 'connecting'}
                      rows={3}
                      modelValue={testPrompt}
                      onUpdateModelValue={(v: any) => { changeTestPrompt(v) }} />
                  </div> : isGrokAccount && promptInputHint ? <p className="text-xs surface-muted">{promptInputHint}</p> : null}
                {supportsImageUpload ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{imageUploadLabel}</label>
                    <div className="flex items-center gap-3">
                      <button className="btn btn-secondary btn-sm shrink-0"
                        type="button"
                        disabled={status === 'connecting'}
                        onClick={() => imageFileInput.current?.click()}>{t('admin.accounts.grok.chooseImageFile')}</button>
                      <span className="min-w-0 truncate text-xs surface-muted">
                        {uploadImageName
                      ? t('common.selectedFile', { name: uploadImageName })
                      : t('common.noFileSelected')}
                      </span>
                      <input className="hidden"
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={status === 'connecting'}
                        onChange={onImageFileChange}
                        ref={imageFileInput} />
                    </div>
                    <p className="text-xs surface-muted">{imageUploadHint}</p>
                    {uploadImagePreview ? <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                        <img className="max-h-40 w-full surface-inset object-contain"
                          src={uploadImagePreview}
                          alt={t('admin.accounts.grok.uploadPreviewAlt')} />
                      </div> : null}
                  </div> : null}
                {supportsAudioUpload ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.grok.audioUploadLabel')}</label>
                    <div className="flex items-center gap-3">
                      <button className="btn btn-secondary btn-sm shrink-0"
                        type="button"
                        disabled={status === 'connecting'}
                        onClick={() => audioFileInput.current?.click()}>{t('admin.accounts.grok.chooseAudioFile')}</button>
                      <span className="min-w-0 truncate text-xs surface-muted">
                        {uploadAudioName
                      ? t('common.selectedFile', { name: uploadAudioName })
                      : t('common.noFileSelected')}
                      </span>
                      <input className="hidden"
                        type="file"
                        accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
                        disabled={status === 'connecting'}
                        onChange={onAudioFileChange}
                        ref={audioFileInput} />
                    </div>
                    <p className="text-xs surface-muted">{t('admin.accounts.grok.audioUploadHint')}</p>
                  </div> : null}
                <div className="group relative">
                  <div className="max-h-[240px] min-h-[120px] overflow-y-auto rounded-lg border border-gray-700 surface-inset p-4 font-mono text-sm dark:border-gray-800 dark:bg-black"
                    ref={terminalRef}>
                    {status === 'idle' ? <div className="flex items-center gap-2 surface-muted">
                        <Icon name="play" size="sm" strokeWidth={2} />
                        <span>{t('admin.accounts.readyToTest')}</span>
                      </div> : status === 'connecting' ? <div className="flex items-center gap-2 text-yellow-400">
                        <Icon className="animate-spin" name="refresh" size="sm" strokeWidth={2} />
                        <span>{t('admin.accounts.connectingToApi')}</span>
                      </div> : null}
                    {outputLines.map((line, index) => (<div className={cls(line.class)} key={index}>{line.text}</div>))}
                    {streamingContent ? <div className="text-green-400">{streamingContent}<span className="animate-pulse">_</span></div> : null}
                    {status === 'success' ? <div className="mt-3 flex items-center gap-2 border-t border-gray-700 pt-3 text-green-400">
                        <Icon name="check" size="sm" strokeWidth={2} />
                        <span>{t('admin.accounts.testCompleted')}</span>
                      </div> : status === 'error' ? <div className="mt-3 flex items-center gap-2 border-t border-gray-700 pt-3 text-red-400"><Icon name="x" size="sm" strokeWidth={2} /><span>{errorMessage}</span></div> : null}
                  </div>
                  {outputLines.length > 0 ? <button className="absolute right-2 top-2 rounded-lg p-1.5 opacity-0 transition-all hover:text-white group-hover:opacity-100 surface-control surface-muted"
                      onClick={copyOutput}
                      title={t('admin.accounts.copyOutput')}><Icon name="link" size="sm" strokeWidth={2} /></button> : null}
                </div>
                {generatedImages.length > 0 ? <div className="space-y-2">
                    <div className="text-xs font-medium surface-muted">{t('admin.accounts.imagePreview')}</div>
                    <div className="flex flex-wrap justify-center gap-3">
                      {generatedImages.map((image, index) => (<div className="group/img relative cursor-pointer overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset shadow-sm transition hover:border-primary-300 hover:shadow-md"
                          onClick={() => setPreviewImageUrl(image.url)}
                          key={`${image.url}-${index}`}>
                          <img className="max-h-[360px] w-full object-contain"
                            src={image.url}
                            alt={t('admin.accounts.imagePreviewAlt', { index: index + 1 })} />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover/img:bg-black/20">
                            <Icon className="text-white opacity-0 drop-shadow-lg transition-opacity group-hover/img:opacity-100"
                              name="eye"
                              size="lg"
                              strokeWidth={2} />
                          </div>
                          <div className="border-t border-[var(--surface-edge)] px-3 py-1.5 text-xs surface-muted">{image.mimeType || 'image/*'}</div>
                        </div>))}
                    </div>
                  </div> : null}
                {generatedAudios.length > 0 ? <div className="space-y-2">
                    <div className="text-xs font-medium surface-muted">{t('admin.accounts.audioPreview')}</div>
                    {generatedAudios.map((audio, index) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-3" key={`audio-${index}`}>
                        <audio className="w-full" src={audio.url} controls></audio>
                        <div className="mt-1 text-xs surface-muted">{audio.mimeType || 'audio/*'}</div>
                      </div>))}
                  </div> : null}
                {generatedVideos.length > 0 ? <div className="space-y-2">
                    <div className="text-xs font-medium surface-muted">{t('admin.accounts.videoPreview')}</div>
                    {generatedVideos.map((video, index) => (<div className="overflow-hidden rounded-lg border border-[var(--surface-edge)] bg-black" key={`video-${index}`}>
                        <video className="max-h-[360px] w-full" src={video.url} controls></video>
                        <div className="border-t border-[var(--surface-edge)] surface-inset px-3 py-1.5 text-xs surface-muted">{video.mimeType || 'video/*'}</div>
                      </div>))}
                  </div> : null}
                <Portal><Fragment>{previewImageUrl ? <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 surface-overlay"
                        onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; setPreviewImageUrl('') }}>
                        <button className="absolute right-4 top-4 rounded-full bg-black/50 p-2 text-white transition-colors hover:bg-black/70 surface-control"
                          onClick={() => setPreviewImageUrl('')}><Icon name="x" size="lg" strokeWidth={2} /></button>
                        <img className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
                          src={previewImageUrl}
                          alt={t('admin.accounts.imageLightboxAlt')} />
                      </div> : null}</Fragment></Portal>
                <div className="flex items-center justify-between px-1 text-xs surface-muted">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1"><Icon name="grid" size="sm" strokeWidth={2} />{" "}{t('admin.accounts.testModel')}</span>
                  </div>
                  <span className="flex items-center gap-1"><Icon name="chat" size="sm" strokeWidth={2} />{" "}{testModeSummary}</span>
                </div>
              </div>
            </BaseDialog>
    </>
  )
}
