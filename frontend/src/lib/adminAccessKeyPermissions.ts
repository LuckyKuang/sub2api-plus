/** Permission labels for the admin access-key settings. */
import { useTranslation } from 'react-i18next'
import i18next from 'i18next'
import type { Permission } from '@/api/admin/adminAccessKeys'

export function useAdminAccessKeyPermissions() {
  const { t } = useTranslation()
  const te = (key: string) => i18next.exists(key)
  function permissionLabel(permission: Permission): string {
    const key = `adminAccessKeys.permissions.${permission.id.replace(/_/g, '_u').replace(/\./g, '_d')}.label`
    return te(key) ? t(key) : t('adminAccessKeys.unknownPermission', { id: permission.id })
  }
  function permissionCategory(permission: Permission): string {
    const key = `adminAccessKeys.permissions.${permission.id.replace(/_/g, '_u').replace(/\./g, '_d')}.category`
    return te(key) ? t(key) : t('adminAccessKeys.other')
  }
  return { permissionLabel, permissionCategory }
}
