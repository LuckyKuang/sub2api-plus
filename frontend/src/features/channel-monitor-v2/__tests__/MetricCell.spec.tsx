import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import MetricCell from '../MetricCell'

describe('MetricCell shipped template', () => {
  it('renders label, value, detail and healthy state with design-system classes', () => {
    const { container } = render(<MetricCell label="请求" value="1,234" detail="12.5 RPM" state="healthy" />)
    expect(container.firstElementChild).toHaveClass('stat-card')
    expect(screen.getByText('请求')).toBeInTheDocument()
    expect(screen.getByText('1,234')).toHaveClass('stat-value', 'text-emerald-600')
    expect(screen.getByText('12.5 RPM')).toHaveClass('surface-muted')
    expect(container.querySelector('[aria-hidden="true"]')).toHaveClass('bg-emerald-500')
  })

  it.each(['', '-', '—'])('renders missing value %j neutrally without a health dot', value => {
    const { container } = render(<MetricCell label="首 Token P50" value={value} detail="-" state="critical" />)
    const valueNode = container.querySelector('.stat-value')
    expect(valueNode).toHaveTextContent(value)
    expect(valueNode).toHaveClass('surface-muted')
    expect(valueNode).not.toHaveClass('text-red-600')
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeInTheDocument()
  })

  it('uses distinct warning and critical colors', () => {
    const { rerender } = render(<MetricCell label="错误" value="10%" detail="1 次" state="warning" />)
    expect(screen.getByText('10%')).toHaveClass('text-amber-600')
    rerender(<MetricCell label="错误" value="50%" detail="5 次" state="critical" />)
    expect(screen.getByText('50%')).toHaveClass('text-red-600')
  })

  it('renders split detail chips without truncation and keeps single detail intact', () => {
    const { container, rerender } = render(<MetricCell label="首 Token P50" value="400ms" detail="AVG 475ms · P90 800ms" state="healthy" />)
    expect(screen.getByText('AVG 475ms')).toHaveClass('whitespace-nowrap')
    expect(screen.getByText('P90 800ms')).toHaveClass('whitespace-nowrap')
    expect(container.querySelector('small.truncate')).not.toBeInTheDocument()
    expect(container).not.toHaveTextContent('…')
    rerender(<MetricCell label="首 Token P50" value="400ms" detail="12.5 RPM" state="healthy" />)
    expect(screen.getByText('12.5 RPM').tagName).toBe('SMALL')
  })
})
