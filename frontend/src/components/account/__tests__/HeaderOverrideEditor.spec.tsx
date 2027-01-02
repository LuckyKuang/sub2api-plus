import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import HeaderOverrideEditor from '../HeaderOverrideEditor'
import type { HeaderOverrideRow } from '../credentialsBuilder'

function Host({ initial, allowVariables = true }: { initial: HeaderOverrideRow[]; allowVariables?: boolean }) {
  const [rows, setRows] = useState(initial)
  return <><output data-testid="rows">{JSON.stringify(rows)}</output><HeaderOverrideEditor rows={rows} allowVariables={allowVariables} onUpdateRows={setRows} /></>
}
const variable = (name: string) => document.querySelector<HTMLElement>(`[data-testid="header-override-variable-${name}"]`)!
const rows = () => JSON.parse(screen.getByTestId('rows').textContent!) as HeaderOverrideRow[]

describe('HeaderOverrideEditor identity variables', () => {
  it('adds a suggested row once, but leaves the name empty when a different value owns it', () => {
    const view = render(<Host initial={[]} />)
    fireEvent.mouseDown(variable('user_id')); fireEvent.click(variable('user_id'))
    expect(rows()).toEqual([{ name: 'x-gateway-user-id', value: '{{user_id}}' }])
    fireEvent.mouseDown(variable('user_id')); fireEvent.click(variable('user_id'))
    expect(rows()).toHaveLength(1)
    view.unmount()
    render(<Host initial={[{ name: 'X-Gateway-User-Id', value: 'fixed' }]} />)
    fireEvent.mouseDown(variable('user_id')); fireEvent.click(variable('user_id'))
    expect(rows()).toEqual([{ name: 'X-Gateway-User-Id', value: 'fixed' }, { name: '', value: '{{user_id}}' }])
  })
  it('inserts at the focused value caret and keeps the preview in sync', async () => {
    const user = userEvent.setup()
    render(<Host initial={[{ name: 'x-trace', value: 'u=;end' }]} />)
    const input = screen.getByTestId('header-override-value')
    input.focus(); input.setSelectionRange(2, 2)
    await user.click(variable('request_id'))
    expect(rows()).toEqual([{ name: 'x-trace', value: 'u={{request_id}};end' }])
    expect(screen.getByTestId('header-override-row-preview')).toHaveTextContent('x-trace: u=6f1c2d3e-8a4b-4c5d-9e0f-a1b2c3d4e5f6;end')
  })
  it('renders valid previews and flags unknown or unavailable variables', () => {
    const view = render(<Host initial={[{ name: 'x-user', value: 'id-{{user_id}}' }, { name: 'x-bad', value: '{{nope}}' }]} />)
    expect(screen.getAllByTestId('header-override-row-preview')).toHaveLength(1)
    expect(screen.getByTestId('header-override-row-preview')).toHaveTextContent('x-user: id-10086')
    expect(screen.getAllByTestId('header-override-row-error')).toHaveLength(1)
    view.unmount()
    render(<Host initial={[{ name: 'x-user', value: '{{user_id}}' }]} allowVariables={false} />)
    expect(screen.queryByTestId('header-override-variables')).toBeNull()
    expect(screen.getByTestId('header-override-variables-unavailable')).toBeVisible()
    expect(screen.getByTestId('header-override-row-error')).toBeVisible()
  })
})
