/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/user/UserBalanceModal.vue
import { useSetup, ref, reactive, watch, useI18n, cls, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import type { AdminUser } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props { show: boolean, user: AdminUser | null, operation: 'add' | 'subtract' 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserBalanceModal(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }; const { t } = useI18n(); const appStore = useAppStore()

    const submitting = ref(false); const form = reactive({ amount: 0, notes: '' })
    watch(() => props.show, (v) => { if(v) { form.amount = 0; form.notes = '' } })

    // 格式化余额：显示完整精度，去除尾部多余的0
    const formatBalance = (value: number) => {
      if (value === 0) return '0.00'
      // 最多保留8位小数，去除尾部的0
      const formatted = value.toFixed(8).replace(/\.?0+$/, '')
      // 确保至少有2位小数
      const parts = formatted.split('.')
      if (parts.length === 1) return formatted + '.00'
      if (parts[1].length === 1) return formatted + '0'
      return formatted
    }

    // 填入全部余额
    const fillAllBalance = () => {
      if (props.user) {
        form.amount = props.user.balance
      }
    }

    const calculateNewBalance = () => {
      if (!props.user) return 0
      const result = props.operation === 'add' ? props.user.balance + form.amount : props.user.balance - form.amount
      // 避免浮点数精度问题导致的 -0.00 显示
      return Math.abs(result) < 1e-10 ? 0 : result
    }
    const handleBalanceSubmit = async () => {
      if (!props.user) return
      if (!form.amount || form.amount <= 0) {
        appStore.showError(t('admin.users.amountRequired'))
        return
      }
      // 退款时验证金额不超过实际余额
      if (props.operation === 'subtract' && form.amount > props.user.balance) {
        appStore.showError(t('admin.users.insufficientBalance'))
        return
      }
      submitting.value = true
      try {
        await adminAPI.users.updateBalance(props.user.id, form.amount, props.operation, form.notes)
        appStore.showSuccess(t('common.success')); emit('success'); emit('close')
      } catch (e: any) {
        console.error('Failed to update balance:', e)
        appStore.showError(e.response?.data?.detail || t('common.error'))
      } finally { submitting.value = false }
    }

    return { t, form, handleBalanceSubmit, formatBalance, fillAllBalance, calculateNewBalance, submitting }
  }, props)
  const { t, form, handleBalanceSubmit, formatBalance, fillAllBalance, calculateNewBalance, submitting } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={props.operation === 'add' ? t('admin.users.deposit') : t('admin.users.withdraw')}
              width="narrow"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={($event: any) => $emit('close')}>{t('common.cancel')}</button>
                  <button className={cls("btn", props.operation === 'add' ? 'bg-emerald-600 text-white' : 'btn-danger')}
                    type="submit"
                    form="balance-form"
                    disabled={submitting.value || !form.amount}>{submitting.value ? t('common.saving') : t('common.confirm')}</button>
                </div></Fragment>}>
              {props.user ? <form className="space-y-5"
                  id="balance-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleBalanceSubmit($event) }}>
                  <div className="flex items-center gap-3 rounded-lg surface-inset p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-100/[0.15]">
                      <span className="text-lg font-medium text-primary-700">{props.user.email.charAt(0).toUpperCase()}</span>
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-gray-900 dark:text-gray-100">{props.user.email}</p>
                      <p className="text-sm surface-muted">{t('admin.users.currentBalance')}: ${formatBalance(props.user.balance)}</p>
                    </div>
                  </div>
                  <div>
                    <label className="input-label">
                      {props.operation === 'add' ? t('admin.users.depositAmount') : t('admin.users.withdrawAmount')}
                    </label>
                    <div className="relative flex gap-2">
                      <div className="relative flex-1">
                        <div className="absolute left-3 top-1/2 -translate-y-1/2 font-medium surface-muted">$</div>
                        <input className="input pl-8"
                          type="number"
                          step="any"
                          min="0"
                          required
                          value={form.amount ?? ''}
                          onChange={($event: any) => { form.amount = toNumber($event.target.value) }} />
                      </div>
                      {props.operation === 'subtract' ? <button className="btn btn-secondary whitespace-nowrap" type="button" onClick={fillAllBalance}>{t('admin.users.withdrawAll')}</button> : null}
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.users.notes')}</label>
                    <textarea className="input" rows="3" value={form.notes ?? ''} onChange={($event: any) => { form.notes = $event.target.value }}></textarea>
                  </div>
                  {form.amount > 0 ? <div className="rounded-lg border border-blue-200 bg-blue-50/[0.15] p-4 dark:border-blue-800 dark:bg-blue-950">
                      <div className="flex items-center justify-between text-sm">
                        <span className="surface-muted">{t('admin.users.newBalance')}:</span>
                        <span className="font-bold text-gray-900 dark:text-gray-100">${formatBalance(calculateNewBalance())}</span>
                      </div>
                    </div> : null}
                </form> : null}
            </BaseDialog>
    </>
  )
}
