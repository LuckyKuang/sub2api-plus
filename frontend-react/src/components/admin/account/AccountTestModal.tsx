/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/account/AccountTestModal.vue
import { useSetup, ref, computed, watch, nextTick, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { Portal } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import './AccountTestModal.css'
const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) } return fn }
import { useClipboard } from '@/lib/vueCompatServices'
import { buildApiUrl } from '@/api/client'
import { ADMIN_UI_REQUEST_HEADER } from '@/api/adminUIRequest'
import { adminAPI } from '@/api/admin'
import type { Account, ClaudeModel } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import TextArea from '@/components/common/TextArea'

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

export default function AccountTestModal(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const { copyToClipboard } = useClipboard()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const terminalRef = ref<HTMLElement | null>(null)
    const status = ref<'idle' | 'connecting' | 'success' | 'error'>('idle')
    const outputLines = ref<OutputLine[]>([])
    const streamingContent = ref('')
    const errorMessage = ref('')
    const availableModels = ref<ClaudeModel[]>([])
    const selectedModelId = ref('')
    const testPrompt = ref('')
    const loadingModels = ref(false)
    let abortController: AbortController | null = null
    const generatedImages = ref<PreviewMedia[]>([])
    const generatedAudios = ref<PreviewMedia[]>([])
    const generatedVideos = ref<PreviewMedia[]>([])
    const previewImageUrl = ref('')
    const testMode = ref<'default' | 'compact'>('default')
    const grokTestMode = ref<'text' | 'image' | 'video' | 'search' | 'tts' | 'stt' | 'realtime'>('text')
    const uploadImageDataURL = ref('')
    const uploadImagePreview = ref('')
    const uploadImageName = ref('')
    const uploadAudioDataURL = ref('')
    const uploadAudioName = ref('')
    const imageFileInput = ref<HTMLInputElement | null>(null)
    const audioFileInput = ref<HTMLInputElement | null>(null)
    const isOpenAIAccount = computed(() => props.account?.platform === 'openai')
    const isGrokAccount = computed(() => props.account?.platform === 'grok')
    const openAITestModeOptions = computed(() => [
      { value: 'default', label: t('admin.accounts.openai.testModeDefault') },
      { value: 'compact', label: t('admin.accounts.openai.testModeCompact') }
    ])
    const grokTestModeOptions = computed(() => [
      { value: 'text', label: t('admin.accounts.grok.testModeText') },
      { value: 'image', label: t('admin.accounts.grok.testModeImage') },
      { value: 'video', label: t('admin.accounts.grok.testModeVideo') },
      { value: 'search', label: t('admin.accounts.grok.testModeSearch') },
      { value: 'tts', label: t('admin.accounts.grok.testModeTTS') },
      { value: 'stt', label: t('admin.accounts.grok.testModeSTT') },
      { value: 'realtime', label: t('admin.accounts.grok.testModeRealtime') }
    ])
    const prioritizedGeminiModels = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3-flash-preview', 'gemini-3-pro-preview', 'gemini-2.0-flash']
    const supportsGeminiImageTest = computed(() => {
      const modelID = selectedModelId.value.toLowerCase()
      if (!modelID.startsWith('gemini-') || !modelID.includes('-image')) return false

      return props.account?.platform === 'gemini' || props.account?.platform === 'antigravity'
    })

    const supportsOpenAIImageTest = computed(() => {
      const modelID = selectedModelId.value.toLowerCase()
      if (!modelID.startsWith('gpt-image-')) return false
      return props.account?.platform === 'openai'
    })

    const isGrokImageModel = (id: string) => {
      const modelID = id.toLowerCase()
      return (
        modelID === 'grok-imagine' ||
        modelID === 'grok-imagine-edit' ||
        modelID.startsWith('grok-imagine-image')
      )
    }
    const isGrokVideoModel = (id: string) => {
      const modelID = id.toLowerCase()
      return modelID.startsWith('grok-imagine-video') || modelID.startsWith('grok-video')
    }
    const isGrokTextModel = (id: string) => !isGrokImageModel(id) && !isGrokVideoModel(id)

    const supportsGrokImageTest = computed(
      () => isGrokAccount.value && grokTestMode.value === 'image'
    )
    const supportsGrokVideoTest = computed(
      () => isGrokAccount.value && grokTestMode.value === 'video'
    )

    const supportsImageTest = computed(
      () => supportsGeminiImageTest.value || supportsOpenAIImageTest.value || supportsGrokImageTest.value
    )

    // Model select only when the mode needs a model.
    const showModelSelect = computed(() => {
      if (!isGrokAccount.value) return true
      return grokTestMode.value === 'text' || grokTestMode.value === 'image' || grokTestMode.value === 'video'
    })

    const modelOptionsForMode = computed(() => {
      if (!isGrokAccount.value) return availableModels.value
      if (grokTestMode.value === 'image') {
        return availableModels.value.filter((m) => isGrokImageModel(m.id))
      }
      if (grokTestMode.value === 'video') {
        return availableModels.value.filter((m) => isGrokVideoModel(m.id))
      }
      if (grokTestMode.value === 'text') {
        return availableModels.value.filter((m) => isGrokTextModel(m.id))
      }
      return []
    })

    const supportsPromptInput = computed(() => {
      if (!isGrokAccount.value) {
        return supportsImageTest.value
      }
      return (
        grokTestMode.value === 'image' ||
        grokTestMode.value === 'video' ||
        grokTestMode.value === 'search' ||
        grokTestMode.value === 'tts'
      )
    })

    const supportsImageUpload = computed(
      () => isGrokAccount.value && (grokTestMode.value === 'image' || grokTestMode.value === 'video')
    )
    const supportsAudioUpload = computed(() => isGrokAccount.value && grokTestMode.value === 'stt')
    const imageUploadLabel = computed(() =>
      grokTestMode.value === 'video'
        ? t('admin.accounts.grok.videoFirstFrameLabel')
        : t('admin.accounts.grok.imageUploadLabel')
    )

    const imageUploadHint = computed(() =>
      grokTestMode.value === 'video'
        ? t('admin.accounts.grok.videoFirstFrameHint')
        : t('admin.accounts.grok.imageUploadHint')
    )

    const readFileAsDataURL = (file: File): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error(t('admin.accounts.grok.fileReadFailed')))
        reader.readAsDataURL(file)
      })

    const onImageFileChange = async (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      if (!file) {
        uploadImageDataURL.value = ''
        uploadImagePreview.value = ''
        uploadImageName.value = ''
        return
      }
      if (file.size > 6 * 1024 * 1024) {
        errorMessage.value = t('admin.accounts.grok.mediaTooLarge')
        status.value = 'error'
        input.value = ''
        return
      }
      try {
        const dataURL = await readFileAsDataURL(file)
        uploadImageDataURL.value = dataURL
        uploadImagePreview.value = dataURL
        uploadImageName.value = file.name
      } catch {
        uploadImageDataURL.value = ''
        uploadImagePreview.value = ''
        uploadImageName.value = ''
        errorMessage.value = t('admin.accounts.grok.fileReadFailed')
        status.value = 'error'
      }
    }

    const onAudioFileChange = async (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      if (!file) {
        uploadAudioDataURL.value = ''
        uploadAudioName.value = ''
        return
      }
      if (file.size > 6 * 1024 * 1024) {
        errorMessage.value = t('admin.accounts.grok.mediaTooLarge')
        status.value = 'error'
        input.value = ''
        return
      }
      try {
        uploadAudioDataURL.value = await readFileAsDataURL(file)
        uploadAudioName.value = file.name
      } catch {
        uploadAudioDataURL.value = ''
        uploadAudioName.value = ''
        errorMessage.value = t('admin.accounts.grok.fileReadFailed')
        status.value = 'error'
      }
    }

    const clearMediaUploads = () => {
      uploadImageDataURL.value = ''
      uploadImagePreview.value = ''
      uploadImageName.value = ''
      uploadAudioDataURL.value = ''
      uploadAudioName.value = ''
      if (imageFileInput.value) imageFileInput.value.value = ''
      if (audioFileInput.value) audioFileInput.value.value = ''
    }

    const promptInputLabel = computed(() => {
      if (supportsGrokVideoTest.value || grokTestMode.value === 'video') {
        return t('admin.accounts.videoPromptLabel')
      }
      if (supportsImageTest.value || grokTestMode.value === 'image') {
        return t('admin.accounts.imagePromptLabel')
      }
      if (grokTestMode.value === 'search') {
        return t('admin.accounts.grok.searchQueryLabel')
      }
      if (grokTestMode.value === 'tts') {
        return t('admin.accounts.grok.ttsTextLabel')
      }
      return t('admin.accounts.imagePromptLabel')
    })

    const promptInputPlaceholder = computed(() => {
      if (grokTestMode.value === 'video') {
        return t('admin.accounts.videoPromptPlaceholder')
      }
      if (grokTestMode.value === 'image' || supportsImageTest.value) {
        return t('admin.accounts.imagePromptPlaceholder')
      }
      if (grokTestMode.value === 'search') {
        return t('admin.accounts.grok.searchQueryPlaceholder')
      }
      if (grokTestMode.value === 'tts') {
        return t('admin.accounts.grok.ttsTextPlaceholder')
      }
      return ''
    })

    const promptInputHint = computed(() => {
      if (grokTestMode.value === 'video') {
        return t('admin.accounts.videoTestHint')
      }
      if (grokTestMode.value === 'image' || supportsImageTest.value) {
        return t('admin.accounts.imageTestHint')
      }
      if (grokTestMode.value === 'search') {
        return t('admin.accounts.grok.searchTestHint')
      }
      if (grokTestMode.value === 'tts') {
        return t('admin.accounts.grok.ttsTestHint')
      }
      if (grokTestMode.value === 'stt') {
        return t('admin.accounts.grok.sttTestHint')
      }
      if (grokTestMode.value === 'realtime') {
        return t('admin.accounts.grok.realtimeTestHint')
      }
      return ''
    })

    const testModeSummary = computed(() => {
      if (isGrokAccount.value) {
        switch (grokTestMode.value) {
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
      if (supportsImageTest.value) return t('admin.accounts.imageTestMode')
      return t('admin.accounts.testPrompt')
    })

    const canStartTest = computed(() => {
      if (status.value === 'connecting') return false
      if (isGrokAccount.value) {
        if (
          grokTestMode.value === 'search' ||
          grokTestMode.value === 'tts' ||
          grokTestMode.value === 'stt' ||
          grokTestMode.value === 'realtime'
        ) {
          return true // standalone modes (prompt/model optional)
        }
        return Boolean(selectedModelId.value)
      }
      return Boolean(selectedModelId.value)
    })

    const sortTestModels = (models: ClaudeModel[]) => {
      const priorityMap = new Map(prioritizedGeminiModels.map((id, index) => [id, index]))

      return [...models].sort((a, b) => {
        const aPriority = priorityMap.get(a.id) ?? Number.MAX_SAFE_INTEGER
        const bPriority = priorityMap.get(b.id) ?? Number.MAX_SAFE_INTEGER
        if (aPriority !== bPriority) return aPriority - bPriority
        return 0
      })
    }

    // Load available models when modal opens
    const applyDefaultPromptForMode = () => {
      if (!supportsPromptInput.value) return
      if (testPrompt.value.trim()) return
      if (grokTestMode.value === 'video') {
        testPrompt.value = t('admin.accounts.videoPromptDefault')
      } else if (grokTestMode.value === 'image' || supportsImageTest.value) {
        testPrompt.value = t('admin.accounts.imagePromptDefault')
      } else if (grokTestMode.value === 'search') {
        testPrompt.value = t('admin.accounts.grok.searchQueryDefault')
      } else if (grokTestMode.value === 'tts') {
        testPrompt.value = t('admin.accounts.grok.ttsTextDefault')
      }
    }

    const pickDefaultModelForMode = () => {
      const opts = modelOptionsForMode.value
      if (!opts.length) {
        selectedModelId.value = ''
        return
      }
      if (opts.some((m) => m.id === selectedModelId.value)) return
      if (grokTestMode.value === 'text') {
        const preferred =
          opts.find((m) => m.id.includes('grok-4.5')) ||
          opts.find((m) => m.id === 'grok') ||
          opts[0]
        selectedModelId.value = preferred.id
        return
      }
      selectedModelId.value = opts[0].id
    }

    watch(
      () => props.show,
      async (newVal) => {
        if (newVal && props.account) {
          testPrompt.value = ''
          testMode.value = 'default'
          grokTestMode.value = 'text'
          resetState()
          await loadAvailableModels()
          if (isGrokAccount.value) {
            pickDefaultModelForMode()
            applyDefaultPromptForMode()
          }
        } else {
          abortStream()
        }
      }
    )

    watch(grokTestMode, () => {
      if (!isGrokAccount.value) return
      testPrompt.value = ''
      clearMediaUploads()
      pickDefaultModelForMode()
      applyDefaultPromptForMode()
    })

    const loadAvailableModels = async () => {
      if (!props.account) return

      loadingModels.value = true
      selectedModelId.value = '' // Reset selection before loading
      try {
        const models = await adminAPI.accounts.getAvailableModels(props.account.id)
        availableModels.value = props.account.platform === 'gemini' || props.account.platform === 'antigravity'
          ? sortTestModels(models)
          : models
        // Default selection by platform
        if (availableModels.value.length > 0) {
          if (props.account.platform === 'gemini') {
            selectedModelId.value = availableModels.value[0].id
          } else if (props.account.platform === 'openai') {
            const stableOpenAIModel = availableModels.value.find((m) => m.id === 'gpt-5.6-sol')
            selectedModelId.value = stableOpenAIModel?.id || availableModels.value[0].id
          } else {
            // Try to select Sonnet as default, otherwise use first model
            const sonnetModel = availableModels.value.find((m) => m.id.includes('sonnet'))
            selectedModelId.value = sonnetModel?.id || availableModels.value[0].id
          }
        }
      } catch (error) {
        console.error('Failed to load available models:', error)
        // Fallback to empty list
        availableModels.value = []
        selectedModelId.value = ''
      } finally {
        loadingModels.value = false
      }
    }

    const resetState = () => {
      status.value = 'idle'
      outputLines.value = []
      streamingContent.value = ''
      errorMessage.value = ''
      generatedImages.value = []
      generatedAudios.value = []
      generatedVideos.value = []
      previewImageUrl.value = ''
    }

    const handleClose = () => {
      abortStream()
      emit('close')
    }

    const abortStream = () => {
      if (abortController) {
        abortController.abort()
        abortController = null
      }
    }

    const addLine = (text: string, className: string = 'text-gray-300') => {
      outputLines.value.push({ text, class: className })
      scrollToBottom()
    }

    const scrollToBottom = async () => {
      await nextTick()
      if (terminalRef.value) {
        terminalRef.value.scrollTop = terminalRef.value.scrollHeight
      }
    }

    const startTest = async () => {
      if (!props.account || !canStartTest.value) return

      resetState()
      status.value = 'connecting'
      addLine(t('admin.accounts.startingTestForAccount', { name: props.account.name }), 'text-blue-400')
      addLine(t('admin.accounts.testAccountTypeLabel', { type: props.account.type }), 'text-gray-400')
      if (isGrokAccount.value) {
        const modeLabel =
          grokTestModeOptions.value.find((o) => o.value === grokTestMode.value)?.label || grokTestMode.value
        addLine(t('admin.accounts.grok.selectedTestMode', { mode: modeLabel }), 'text-gray-400')
      }
      addLine('', 'text-gray-300')

      abortStream()

      abortController = new AbortController()

      try {
        const requestBody: {
          model_id: string
          prompt: string
          mode?: string
          image_data_url?: string
          audio_data_url?: string
        } = {
          model_id: showModelSelect.value ? selectedModelId.value : '',
          prompt: supportsPromptInput.value ? testPrompt.value.trim() : ''
        }
        if (isOpenAIAccount.value) {
          requestBody.mode = testMode.value
        }
        if (isGrokAccount.value) {
          // Always send explicit Grok mode. search/tts/stt/realtime are standalone
          // endpoints (no free-form model select). text/image/video use optional model.
          requestBody.mode = grokTestMode.value
          if (
            grokTestMode.value === 'search' ||
            grokTestMode.value === 'tts' ||
            grokTestMode.value === 'stt' ||
            grokTestMode.value === 'realtime'
          ) {
            requestBody.model_id = ''
          }
          if (uploadImageDataURL.value && (grokTestMode.value === 'image' || grokTestMode.value === 'video')) {
            requestBody.image_data_url = uploadImageDataURL.value
          }
          if (uploadAudioDataURL.value && grokTestMode.value === 'stt') {
            requestBody.audio_data_url = uploadAudioDataURL.value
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
          signal: abortController.signal
        })

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`)
        }

        const reader = response.body?.getReader()
        if (!reader) {
          throw new Error(t('admin.accounts.grok.noResponseBody'))
        }

        const decoder = new TextDecoder()
        let buffer = ''

        while (true) {
          const { done, value } = await reader.read()
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const jsonStr = line.slice(6).trim()
              if (jsonStr) {
                try {
                  const event = JSON.parse(jsonStr)
                  handleEvent(event)
                } catch (e) {
                  console.error('Failed to parse SSE event:', e)
                }
              }
            }
          }
        }
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          status.value = 'idle'
          return
        }
        status.value = 'error'
        const msg = error instanceof Error ? error.message : t('common.unknownError')
        errorMessage.value = msg
        addLine(t('admin.accounts.errorPrefix', { message: msg }), 'text-red-400')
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
            isGrokAccount.value
              ? grokTestMode.value === 'video'
                ? t('admin.accounts.sendingVideoRequest')
                : grokTestMode.value === 'image'
                  ? t('admin.accounts.sendingImageRequest')
                  : grokTestMode.value === 'search'
                    ? t('admin.accounts.grok.sendingSearchRequest')
                    : grokTestMode.value === 'tts'
                      ? t('admin.accounts.grok.sendingTTSRequest')
                      : grokTestMode.value === 'stt'
                        ? t('admin.accounts.grok.sendingSTTRequest')
                        : grokTestMode.value === 'realtime'
                          ? t('admin.accounts.grok.sendingRealtimeRequest')
                          : t('admin.accounts.sendingTestMessage')
              : supportsImageTest.value
                ? t('admin.accounts.sendingImageRequest')
                : t('admin.accounts.sendingTestMessage'),
            'text-gray-400'
          )
          addLine('', 'text-gray-300')
          addLine(t('admin.accounts.response'), 'text-yellow-400')
          break

        case 'content':
          if (event.text) {
            streamingContent.value += event.text
            scrollToBottom()
          }
          break

        case 'image':
          if (event.image_url) {
            generatedImages.value.push({
              url: event.image_url,
              mimeType: event.mime_type
            })
            addLine(t('admin.accounts.imageReceived', { count: generatedImages.value.length }), 'text-purple-300')
          }
          break

        case 'audio':
          if (event.audio_url) {
            generatedAudios.value.push({
              url: event.audio_url,
              mimeType: event.mime_type
            })
            addLine(t('admin.accounts.audioReceived', { count: generatedAudios.value.length }), 'text-purple-300')
          }
          break

        case 'video':
          if (event.video_url) {
            generatedVideos.value.push({
              url: event.video_url,
              mimeType: event.mime_type
            })
            addLine(t('admin.accounts.videoReceived', { count: generatedVideos.value.length }), 'text-purple-300')
          }
          break

        case 'status':
          if (event.text) {
            addLine(event.text, 'text-cyan-300')
          }
          break

        case 'test_complete':
          // Move streaming content to output lines
          if (streamingContent.value) {
            addLine(streamingContent.value, 'text-green-300')
            streamingContent.value = ''
          }
          if (event.success) {
            status.value = 'success'
          } else {
            status.value = 'error'
            errorMessage.value = event.error || t('admin.accounts.testFailed')
          }
          break

        case 'error':
          status.value = 'error'
          errorMessage.value = event.error || t('common.unknownError')
          if (streamingContent.value) {
            addLine(streamingContent.value, 'text-green-300')
            streamingContent.value = ''
          }
          break
      }
    }

    const copyOutput = () => {
      const text = outputLines.value.map((l) => l.text).join('\n')
      copyToClipboard(text, t('admin.accounts.outputCopied'))
    }

    return { t, handleClose, startTest, onImageFileChange, onAudioFileChange, copyOutput, canStartTest, status, grokTestModeOptions, grokTestMode, isGrokAccount, modelOptionsForMode, loadingModels, selectedModelId, showModelSelect, openAITestModeOptions, testMode, isOpenAIAccount, promptInputLabel, promptInputPlaceholder, promptInputHint, testPrompt, supportsPromptInput, imageUploadLabel, imageFileInput, uploadImageName, imageUploadHint, uploadImagePreview, supportsImageUpload, audioFileInput, uploadAudioName, supportsAudioUpload, terminalRef, outputLines, streamingContent, errorMessage, generatedImages, previewImageUrl, generatedAudios, generatedVideos, testModeSummary }
  }, props)
  const { t, handleClose, startTest, onImageFileChange, onAudioFileChange, copyOutput, canStartTest, status, grokTestModeOptions, grokTestMode, isGrokAccount, modelOptionsForMode, loadingModels, selectedModelId, showModelSelect, openAITestModeOptions, testMode, isOpenAIAccount, promptInputLabel, promptInputPlaceholder, promptInputHint, testPrompt, supportsPromptInput, imageUploadLabel, imageFileInput, uploadImageName, imageUploadHint, uploadImagePreview, supportsImageUpload, audioFileInput, uploadAudioName, supportsAudioUpload, terminalRef, outputLines, streamingContent, errorMessage, generatedImages, previewImageUrl, generatedAudios, generatedVideos, testModeSummary } = $s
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
                  !canStartTest.value
                    ? 'cursor-not-allowed bg-primary-400 text-white'
                    : status.value === 'success'
                      ? 'bg-green-500 text-white hover:bg-green-600'
                      : status.value === 'error'
                        ? 'bg-orange-500 text-white hover:bg-orange-600'
                        : 'bg-primary-500 text-white hover:bg-primary-600'
                ])}
                    onClick={startTest}
                    disabled={!canStartTest.value}>
                    {status.value === 'connecting' ? <Icon className="animate-spin" name="refresh" size="sm" strokeWidth={2} /> : status.value === 'idle' ? <Icon name="play" size="sm" strokeWidth={2} /> : <Icon name="refresh" size="sm" strokeWidth={2} />}
                    <span>
                      {status.value === 'connecting'
                      ? t('admin.accounts.testing')
                      : status.value === 'idle'
                        ? t('admin.accounts.startTest')
                        : t('admin.accounts.retry')}
                    </span>
                  </button>
                </div></Fragment>}>
              <div className="space-y-4">
                {props.account ? <div className="surface-subcard flex items-center justify-between p-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-primary-500 to-primary-600"><Icon className="text-white" name="play" size="md" strokeWidth={2} /></div>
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
                {isGrokAccount.value ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.grok.testMode')}</label>
                    <Select options={grokTestModeOptions.value}
                      disabled={status.value === 'connecting'}
                      value={grokTestMode.value}
                      onChange={(v: any) => { grokTestMode.value = v }} />
                    <p className="text-xs surface-muted">{t('admin.accounts.grok.testModeHint')}</p>
                  </div> : null}
                {showModelSelect.value ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.selectTestModel')}</label>
                    <Select options={modelOptionsForMode.value}
                      disabled={loadingModels.value || status.value === 'connecting'}
                      valueKey="id"
                      labelKey="display_name"
                      placeholder={loadingModels.value ? t('common.loading') + '...' : t('admin.accounts.selectTestModel')}
                      value={selectedModelId.value}
                      onChange={(v: any) => { selectedModelId.value = v }} />
                  </div> : null}
                {isOpenAIAccount.value ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.openai.testMode')}</label>
                    <Select options={openAITestModeOptions.value}
                      disabled={status.value === 'connecting'}
                      value={testMode.value}
                      onChange={(v: any) => { testMode.value = v }} />
                  </div> : null}
                {supportsPromptInput.value ? <div className="space-y-1.5">
                    <TextArea label={promptInputLabel.value}
                      placeholder={promptInputPlaceholder.value}
                      hint={promptInputHint.value}
                      disabled={status.value === 'connecting'}
                      rows="3"
                      modelValue={testPrompt.value}
                      onUpdateModelValue={(v: any) => { testPrompt.value = v }} />
                  </div> : isGrokAccount.value && promptInputHint.value ? <p className="text-xs surface-muted">{promptInputHint.value}</p> : null}
                {supportsImageUpload.value ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{imageUploadLabel.value}</label>
                    <div className="flex items-center gap-3">
                      <button className="btn btn-secondary btn-sm shrink-0"
                        type="button"
                        disabled={status.value === 'connecting'}
                        onClick={($event: any) => imageFileInput.value?.click()}>{t('admin.accounts.grok.chooseImageFile')}</button>
                      <span className="min-w-0 truncate text-xs surface-muted">
                        {uploadImageName.value
                      ? t('common.selectedFile', { name: uploadImageName.value })
                      : t('common.noFileSelected')}
                      </span>
                      <input className="hidden"
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={status.value === 'connecting'}
                        onChange={onImageFileChange}
                        ref={__refSetter(imageFileInput)} />
                    </div>
                    <p className="text-xs surface-muted">{imageUploadHint.value}</p>
                    {uploadImagePreview.value ? <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                        <img className="max-h-40 w-full surface-inset object-contain"
                          src={uploadImagePreview.value}
                          alt={t('admin.accounts.grok.uploadPreviewAlt')} />
                      </div> : null}
                  </div> : null}
                {supportsAudioUpload.value ? <div className="space-y-1.5">
                    <label className="text-sm font-medium surface-muted">{t('admin.accounts.grok.audioUploadLabel')}</label>
                    <div className="flex items-center gap-3">
                      <button className="btn btn-secondary btn-sm shrink-0"
                        type="button"
                        disabled={status.value === 'connecting'}
                        onClick={($event: any) => audioFileInput.value?.click()}>{t('admin.accounts.grok.chooseAudioFile')}</button>
                      <span className="min-w-0 truncate text-xs surface-muted">
                        {uploadAudioName.value
                      ? t('common.selectedFile', { name: uploadAudioName.value })
                      : t('common.noFileSelected')}
                      </span>
                      <input className="hidden"
                        type="file"
                        accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
                        disabled={status.value === 'connecting'}
                        onChange={onAudioFileChange}
                        ref={__refSetter(audioFileInput)} />
                    </div>
                    <p className="text-xs surface-muted">{t('admin.accounts.grok.audioUploadHint')}</p>
                  </div> : null}
                <div className="group relative">
                  <div className="max-h-[240px] min-h-[120px] overflow-y-auto rounded-lg border border-gray-700 surface-inset p-4 font-mono text-sm dark:border-gray-800 dark:bg-black"
                    ref={__refSetter(terminalRef)}>
                    {status.value === 'idle' ? <div className="flex items-center gap-2 surface-muted">
                        <Icon name="play" size="sm" strokeWidth={2} />
                        <span>{t('admin.accounts.readyToTest')}</span>
                      </div> : status.value === 'connecting' ? <div className="flex items-center gap-2 text-yellow-400">
                        <Icon className="animate-spin" name="refresh" size="sm" strokeWidth={2} />
                        <span>{t('admin.accounts.connectingToApi')}</span>
                      </div> : null}
                    {vFor(outputLines.value, (line, index) => (<div className={cls(line.class)} key={index}>{line.text}</div>))}
                    {streamingContent.value ? <div className="text-green-400">{streamingContent.value}<span className="animate-pulse">_</span></div> : null}
                    {status.value === 'success' ? <div className="mt-3 flex items-center gap-2 border-t border-gray-700 pt-3 text-green-400">
                        <Icon name="check" size="sm" strokeWidth={2} />
                        <span>{t('admin.accounts.testCompleted')}</span>
                      </div> : status.value === 'error' ? <div className="mt-3 flex items-center gap-2 border-t border-gray-700 pt-3 text-red-400"><Icon name="x" size="sm" strokeWidth={2} /><span>{errorMessage.value}</span></div> : null}
                  </div>
                  {outputLines.value.length > 0 ? <button className="absolute right-2 top-2 rounded-lg p-1.5 opacity-0 transition-all hover:text-white group-hover:opacity-100 surface-control surface-muted"
                      onClick={copyOutput}
                      title={t('admin.accounts.copyOutput')}><Icon name="link" size="sm" strokeWidth={2} /></button> : null}
                </div>
                {generatedImages.value.length > 0 ? <div className="space-y-2">
                    <div className="text-xs font-medium surface-muted">{t('admin.accounts.imagePreview')}</div>
                    <div className="flex flex-wrap justify-center gap-3">
                      {vFor(generatedImages.value, (image, index) => (<div className="group/img relative cursor-pointer overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset shadow-sm transition hover:border-primary-300 hover:shadow-md"
                          onClick={($event: any) => previewImageUrl.value = image.url}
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
                {generatedAudios.value.length > 0 ? <div className="space-y-2">
                    <div className="text-xs font-medium surface-muted">{t('admin.accounts.audioPreview')}</div>
                    {vFor(generatedAudios.value, (audio, index) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-3" key={`audio-${index}`}>
                        <audio className="w-full" src={audio.url} controls type={audio.mimeType}></audio>
                        <div className="mt-1 text-xs surface-muted">{audio.mimeType || 'audio/*'}</div>
                      </div>))}
                  </div> : null}
                {generatedVideos.value.length > 0 ? <div className="space-y-2">
                    <div className="text-xs font-medium surface-muted">{t('admin.accounts.videoPreview')}</div>
                    {vFor(generatedVideos.value, (video, index) => (<div className="overflow-hidden rounded-lg border border-[var(--surface-edge)] bg-black" key={`video-${index}`}>
                        <video className="max-h-[360px] w-full" src={video.url} controls type={video.mimeType}></video>
                        <div className="border-t border-[var(--surface-edge)] surface-inset px-3 py-1.5 text-xs surface-muted">{video.mimeType || 'video/*'}</div>
                      </div>))}
                  </div> : null}
                <Portal><Fragment>{previewImageUrl.value ? <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 surface-overlay"
                        onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; previewImageUrl.value = '' }}>
                        <button className="absolute right-4 top-4 rounded-full bg-black/50 p-2 text-white transition-colors hover:bg-black/70 surface-control"
                          onClick={($event: any) => previewImageUrl.value = ''}><Icon name="x" size="lg" strokeWidth={2} /></button>
                        <img className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
                          src={previewImageUrl.value}
                          alt={t('admin.accounts.imageLightboxAlt')} />
                      </div> : null}</Fragment></Portal>
                <div className="flex items-center justify-between px-1 text-xs surface-muted">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1"><Icon name="grid" size="sm" strokeWidth={2} />{" "}{t('admin.accounts.testModel')}</span>
                  </div>
                  <span className="flex items-center gap-1"><Icon name="chat" size="sm" strokeWidth={2} />{" "}{testModeSummary.value}</span>
                </div>
              </div>
            </BaseDialog>
    </>
  )
}
