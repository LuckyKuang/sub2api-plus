import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import OpenAIImageSizeTiersField from '../OpenAIImageSizeTiersField'
import { applyOpenAIImageSizeTiersToExtra, openAIImageSizeTiersPayload, readOpenAIImageSizeTiers, type OpenAIImageSizeTier } from '../openaiImageSizeTiers'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('openaiImageSizeTiers helpers', () => {
  it('reads unrestricted extra as all tiers', () => {
    expect(readOpenAIImageSizeTiers(undefined)).toEqual(['1K', '2K', '4K'])
    expect(readOpenAIImageSizeTiers({ openai_image_size_tiers: [] })).toEqual(['1K', '2K', '4K'])
    expect(readOpenAIImageSizeTiers({ openai_image_size_tiers: ['8K'] })).toEqual(['1K', '2K', '4K'])
  })
  it('reads restricted tiers in canonical order', () => {
    expect(readOpenAIImageSizeTiers({ openai_image_size_tiers: ['4k', ' 1K'] })).toEqual(['1K', '4K'])
  })
  it('omits the key when every tier is allowed', () => {
    expect(openAIImageSizeTiersPayload(['4K', '1K', '2K'])).toBeNull()
    expect(openAIImageSizeTiersPayload(['2K', '1K'])).toEqual(['1K', '2K'])
    const extra: Record<string, unknown> = { openai_image_size_tiers: ['4K'] }
    applyOpenAIImageSizeTiersToExtra(extra, ['1K', '2K', '4K'])
    expect(extra).not.toHaveProperty('openai_image_size_tiers')
    applyOpenAIImageSizeTiersToExtra(extra, ['4K'])
    expect(extra.openai_image_size_tiers).toEqual(['4K'])
  })
})

describe('OpenAIImageSizeTiersField', () => {
  it('toggles tiers and keeps at least one selected', () => {
    function Harness() {
      const [value, setValue] = useState<OpenAIImageSizeTier[]>(['1K', '2K', '4K'])
      return <OpenAIImageSizeTiersField modelValue={value} onUpdateModelValue={setValue} />
    }
    render(<Harness />)
    fireEvent.click(screen.getByTestId('openai-image-size-tier-4K'))
    expect(screen.getByTestId('openai-image-size-tier-4K')).not.toBeChecked()
    expect(screen.getByTestId('openai-image-size-tier-1K')).toBeChecked()
    expect(screen.getByTestId('openai-image-size-tier-2K')).toBeChecked()
    fireEvent.click(screen.getByTestId('openai-image-size-tier-1K'))
    expect(screen.getByTestId('openai-image-size-tier-2K')).toBeChecked()
    fireEvent.click(screen.getByTestId('openai-image-size-tier-2K'))
    expect(screen.getByTestId('openai-image-size-tier-2K')).toBeChecked()
    fireEvent.click(screen.getByTestId('openai-image-size-tier-4K'))
    expect(screen.getByTestId('openai-image-size-tier-2K')).toBeChecked()
    expect(screen.getByTestId('openai-image-size-tier-4K')).toBeChecked()
  })
})
