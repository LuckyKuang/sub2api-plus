import { act, render, screen } from '@testing-library/react'
import { beforeAll, expect, it } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import { DataTable, Select, StatusBadge } from '../AdminUI'

// The empty table and a closed filter must follow live language changes.
// Invalid locales and changing back must preserve the selection; switching
// languages alone may never trigger a search or an update.
beforeAll(async () => { await initI18n() })
it('localizes the empty list and filter without remounting or changing the filter', async () => {
  const changes: string[] = []
  await setLocale('zh')
  render(<><Select value="" onChange={value => changes.push(value)} options={[]} />
    <DataTable rows={[]} columns={[]} loading={false} /></>)
  const trigger = screen.getByRole('button')
  expect(trigger).toHaveTextContent('全部')
  expect(screen.getByText('暂无数据')).toBeVisible()
  await act(() => setLocale('invalid'))
  expect(trigger).toHaveTextContent('全部')
  await act(() => setLocale('en'))
  expect(trigger).toHaveTextContent('All')
  expect(screen.getByText('No records')).toBeVisible()
  expect(changes).toEqual([])
})

// Known codes have labels. New backend states retain their exact spelling;
// neither rerendering nor switching locale should turn them into missing keys.
it('translates known status codes and keeps unknown values readable', async () => {
  await setLocale('zh')
  render(<><StatusBadge status="active" /><StatusBadge status="future_state" /></>)
  expect(screen.getByText('启用')).toBeVisible()
  expect(screen.getByText('future_state')).toBeVisible()
  await act(() => setLocale('en'))
  expect(screen.getByText('Active')).toBeVisible()
  expect(screen.getByText('future_state')).toBeVisible()
})
