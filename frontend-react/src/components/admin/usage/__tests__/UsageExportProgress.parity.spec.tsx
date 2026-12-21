import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UsageExportProgress from '../UsageExportProgress'

const captured = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }))

vi.mock('@/components/common/ExportProgressDialog', () => ({
  default: (props: Record<string, unknown>) => {
    captured.props = props
    return props.show ? <section data-testid="export-progress-dialog">
      <button type="button" onClick={props.onCancel as () => void}>Cancel export</button>
    </section> : null
  },
}))

const mountProgress = (props: Record<string, unknown> = {}) => render(<UsageExportProgress
  show
  progress={35}
  current={7}
  total={20}
  estimatedTime="5 seconds"
  onCancel={vi.fn()}
  {...props}
/>)

beforeEach(() => { captured.props = null })

describe('UsageExportProgress', () => {
  it('forwards every progress prop and reacts to updates', () => {
    const view = mountProgress()
    expect(captured.props).toMatchObject({
      show: true, progress: 35, current: 7, total: 20, estimatedTime: '5 seconds',
    })

    view.rerender(<UsageExportProgress
      show={false}
      progress={100}
      current={20}
      total={20}
      estimatedTime=""
      onCancel={vi.fn()}
    />)
    expect(captured.props).toMatchObject({
      show: false, progress: 100, current: 20, total: 20, estimatedTime: '',
    })
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  for (const { title, props } of [
    { title: 'forwards raw boundary values +0/+0/+0 to the normalizing dialog', props: { progress: 0, current: 0, total: 0 } },
    { title: 'forwards raw boundary values -1/-1/20 to the normalizing dialog', props: { progress: -1, current: -1, total: 20 } },
    { title: 'forwards raw boundary values 101/21/20 to the normalizing dialog', props: { progress: 101, current: 21, total: 20 } },
    { title: 'forwards raw boundary values NaN/+0/20 to the normalizing dialog', props: { progress: Number.NaN, current: 0, total: 20 } },
    { title: 'forwards raw boundary values Infinity/+0/20 to the normalizing dialog', props: { progress: Number.POSITIVE_INFINITY, current: 0, total: 20 } },
  ]) {
    it(title, () => {
      mountProgress(props)
      expect(captured.props).toMatchObject(props)
    })
  }

  it('emits one cancel action when the shared dialog cancels', () => {
    const onCancel = vi.fn()
    mountProgress({ onCancel })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(captured.props?.show).toBe(true)
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
})
