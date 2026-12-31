/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { userAPI } from '@/api'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext } from '@/utils/adminSupportContext'
import type { User } from '@/types'
import { extractApiErrorMessage } from '@/utils/apiError'

interface Props {
  user: User | null
  embedded?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfileAvatarCard2(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const embedded = props.embedded ?? false

  const targetAvatarUploadBytes = 20 * 1024
  const avatarScaleSteps = [1, 0.92, 0.84, 0.76, 0.68, 0.6, 0.52, 0.44, 0.36]
  const avatarQualitySteps = [0.92, 0.84, 0.76, 0.68, 0.6, 0.52, 0.44, 0.36]
  const [avatarDraft, setAvatarDraft] = useState('')
  const [avatarSaving, setAvatarSaving] = useState(false)

  const displayName = props.user?.username?.trim() || props.user?.email?.trim() || t('profile.user')
  const avatarInitial = displayName.charAt(0).toUpperCase() || 'U'
  const avatarPreviewUrl = avatarDraft.trim() || props.user?.avatar_url?.trim() || ''

  useEffect(() => {
    setAvatarDraft('')
  }, [props.user?.avatar_url])

  function normalizeUploadedAvatar(value: string): string | null {
    const normalized = value.trim()
    if (!normalized) {
      return null
    }

    if (!/^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(normalized)) {
      useAppStore.getState().showError(t('profile.avatar.uploadRequired'))
      return null
    }

    return normalized
  }

  function readFileAsDataURL(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
      reader.onerror = () => reject(reader.error ?? new Error('avatar_read_failed'))
      reader.readAsDataURL(file)
    })
  }

  function loadImage(dataURL: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error(t('profile.avatar.readFailed')))
      image.src = dataURL
    })
  }

  function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error(t('profile.avatar.compressFailed')))
          return
        }
        resolve(blob)
      }, type, quality)
    })
  }

  async function compressAvatarFile(file: File): Promise<File> {
    const sourceDataURL = await readFileAsDataURL(file)
    const image = await loadImage(sourceDataURL)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error(t('profile.avatar.compressFailed'))
    }

    for (const scale of avatarScaleSteps) {
      const width = Math.max(1, Math.round(image.naturalWidth * scale))
      const height = Math.max(1, Math.round(image.naturalHeight * scale))
      canvas.width = width
      canvas.height = height
      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(image, 0, 0, width, height)

      for (const quality of avatarQualitySteps) {
        const blob = await canvasToBlob(canvas, 'image/webp', quality)
        if (blob.size <= targetAvatarUploadBytes) {
          const fileName = file.name.replace(/\.[^.]+$/, '') || 'avatar'
          return new File([blob], `${fileName}.webp`, { type: 'image/webp' })
        }
      }
    }

    throw new Error(t('profile.avatar.compressTooLarge'))
  }

  async function prepareAvatarUpload(file: File): Promise<File> {
    if (!file.type.startsWith('image/')) {
      throw new Error(t('profile.avatar.invalidType'))
    }
    if (file.type === 'image/gif') {
      if (file.size > targetAvatarUploadBytes) {
        throw new Error(t('profile.avatar.gifTooLarge'))
      }
      return file
    }
    if (file.size <= targetAvatarUploadBytes) {
      return file
    }
    return compressAvatarFile(file)
  }

  async function handleAvatarFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target as HTMLInputElement | null
    const file = input?.files?.[0]
    if (input) {
      input.value = ''
    }
    if (!file) {
      return
    }

    try {
      const preparedFile = await prepareAvatarUpload(file)
      const dataURL = await readFileAsDataURL(preparedFile)
      const normalized = normalizeUploadedAvatar(dataURL)
      if (!normalized) {
        return
      }
      setAvatarDraft(normalized)
    } catch (error: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(error, tRef.current('common.error')))
    }
  }

  async function handleAvatarSave() {
    const normalized = normalizeUploadedAvatar(avatarDraft)
    if (!normalized) {
      return
    }

    setAvatarSaving(true)
    try {
      const updated = await userAPI.updateProfile({ avatar_url: normalized })
      if (!adminSupportContext.value) useAuthStore.setState({ user: updated })
      setAvatarDraft(updated.avatar_url?.trim() || '')
      useAppStore.getState().showSuccess(t('profile.avatar.saveSuccess'))
    } catch (error: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('common.error')))
    } finally {
      setAvatarSaving(false)
    }
  }

  async function handleAvatarDelete() {
    if (avatarSaving) {
      return
    }
    if (!avatarDraft.trim() && !propsRef.current.user?.avatar_url?.trim()) {
      useAppStore.getState().showError(t('profile.avatar.emptyDeleteHint'))
      return
    }

    setAvatarSaving(true)
    try {
      const updated = await userAPI.updateProfile({ avatar_url: '' })
      if (!adminSupportContext.value) useAuthStore.setState({ user: updated })
      setAvatarDraft('')
      useAppStore.getState().showSuccess(t('profile.avatar.deleteSuccess'))
    } catch (error: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('common.error')))
    } finally {
      setAvatarSaving(false)
    }
  }

  return (
    <>
      <div data-support-readonly="" className={cls(embedded ? 'space-y-4' : 'card card-enter', props.className)}>
        {!embedded ? <div className="section-head">
          <div className="card-header-stack">
            <h2 className="card-title">{t('profile.avatar.title')}</h2>
            <p className="card-desc">{t('profile.avatar.description')}</p>
          </div>
        </div> : null}
        <div className={cls(embedded ? 'space-y-3' : 'flex flex-col gap-5 section-body sm:flex-row sm:items-start')}>
          <div className={cls(embedded
            ? 'flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-linear-to-br from-indigo-500 via-violet-500 to-pink-500 text-xl font-bold text-white shadow-sm'
            : 'flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-linear-to-br from-indigo-500 via-violet-500 to-pink-500 text-3xl font-bold text-white shadow-sm')}>
            {avatarPreviewUrl ? <img className="h-full w-full object-cover"
              data-testid="profile-avatar-preview"
              src={avatarPreviewUrl}
              alt={displayName} /> : <span>{avatarInitial}</span>}
          </div>
          <div className={cls(embedded ? 'space-y-3' : 'min-w-0 flex-1 space-y-4')}>
            <div className="space-y-1">
              {embedded ? <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('profile.avatar.title')}</p> : <p className="text-sm font-medium text-gray-900 dark:text-white">{displayName}</p>}
              <p className="text-sm surface-muted">{t('profile.avatar.uploadHint')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="btn btn-secondary btn-sm cursor-pointer">
                <input className="hidden"
                  data-testid="profile-avatar-file-input"
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarFileChange} />
                {" "}
                {t('profile.avatar.uploadAction')}
              </label>
              <button className="btn btn-primary btn-sm"
                data-testid="profile-avatar-save"
                type="button"
                disabled={avatarSaving || !avatarDraft}
                onClick={handleAvatarSave}>{t('common.save')}</button>
              <button className="btn btn-secondary btn-sm"
                data-testid="profile-avatar-delete"
                type="button"
                disabled={avatarSaving}
                onClick={handleAvatarDelete}>{t('common.delete')}</button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
