// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/settings/OpenAIFastPolicyUserSelector.vue
import { useSetup, ref, computed, watch, onMounted, onUnmounted, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment, useCallback } from 'react'
import { adminAPI } from "@/api/admin";
import type { SimpleUser } from "@/api/admin/usage";
import { Icon } from '@/components/common/Icon'

interface Props {
  modelValue: number[];

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpenAIFastPolicyUserSelector(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n();
    const containerRef = ref<HTMLElement | null>(null);
    const searchQuery = ref("");
    const searchResults = ref<SimpleUser[]>([]);
    const searchLoading = ref(false);
    const showDropdown = ref(false);
    const selectedUsers = ref<Record<number, SimpleUser>>({});
    let searchTimer: ReturnType<typeof setTimeout> | null = null;
    let searchSequence = 0;

    const selectedUserIds = computed(() =>
      Array.from(new Set(props.modelValue.filter((id) => Number.isInteger(id) && id > 0))),
    );

    const availableResults = computed(() => {
      const selected = new Set(selectedUserIds.value);
      return searchResults.value
        .filter((user) => !selected.has(user.id))
        .sort((a, b) => Number(a.deleted) - Number(b.deleted));
    });

    function selectedUserLabel(userId: number): string {
      return selectedUsers.value[userId]?.email ||
        t("admin.settings.openaiFastPolicy.userIdFallback", { id: userId });
    }

    function clearPendingSearch(): void {
      if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = null;
      }
      searchSequence += 1;
    }

    function debounceSearch(): void {
      clearPendingSearch();
      const query = searchQuery.value.trim();
      showDropdown.value = true;
      if (!query) {
        searchResults.value = [];
        searchLoading.value = false;
        return;
      }

      const sequence = searchSequence;
      searchTimer = setTimeout(async () => {
        searchLoading.value = true;
        try {
          const results = await adminAPI.usage.searchUsers(query);
          if (sequence === searchSequence) {
            searchResults.value = results;
          }
        } catch {
          if (sequence === searchSequence) {
            searchResults.value = [];
          }
        } finally {
          if (sequence === searchSequence) {
            searchLoading.value = false;
          }
        }
      }, 300);
    }

    function selectUser(user: SimpleUser): void {
      selectedUsers.value = { ...selectedUsers.value, [user.id]: user };
      emit("update:modelValue", [...selectedUserIds.value, user.id]);
      clearPendingSearch();
      searchQuery.value = "";
      searchResults.value = [];
      searchLoading.value = false;
      showDropdown.value = false;
    }

    function removeUser(userId: number): void {
      emit(
        "update:modelValue",
        selectedUserIds.value.filter((id) => id !== userId),
      );
    }

    async function hydrateSelectedUsers(userIds: number[]): Promise<void> {
      const missing = userIds.filter((id) => !selectedUsers.value[id]);
      if (missing.length === 0) return;

      const users = await Promise.all(
        missing.map(async (id) => {
          try {
            const user = await adminAPI.users.getById(id, true);
            return {
              id: user.id,
              email: user.email,
              deleted: Boolean(user.deleted_at),
            } satisfies SimpleUser;
          } catch {
            return null;
          }
        }),
      );

      const next = { ...selectedUsers.value };
      for (const user of users) {
        if (user && props.modelValue.includes(user.id)) {
          next[user.id] = user;
        }
      }
      selectedUsers.value = next;
    }

    function handleDocumentClick(event: MouseEvent): void {
      const target = event.target as Node | null;
      if (target && !containerRef.value?.contains(target)) {
        showDropdown.value = false;
      }
    }

    watch(
      selectedUserIds,
      (userIds) => {
        void hydrateSelectedUsers(userIds);
      },
      { immediate: true },
    );

    onMounted(() => {
      document.addEventListener("click", handleDocumentClick);
    });

    onUnmounted(() => {
      clearPendingSearch();
      document.removeEventListener("click", handleDocumentClick);
    });

    return { selectedUserLabel, t, removeUser, debounceSearch, selectUser, containerRef, selectedUserIds, selectedUsers, showDropdown, searchQuery, searchLoading, availableResults }
  }, props)
  const { selectedUserLabel, t, removeUser, debounceSearch, selectUser, containerRef, selectedUserIds, selectedUsers, showDropdown, searchQuery, searchLoading, availableResults } = $s
  const bindContainerRef = useCallback((el: any) => { containerRef.value = el }, [containerRef])
  return (
    <>
      <div className={cls("relative", props.className)} ref={bindContainerRef}>
              {selectedUserIds.value.length > 0 ? <div className="mb-2 flex flex-wrap gap-2">
                  {vFor(selectedUserIds.value, (userId) => (<span className="inline-flex max-w-full items-center gap-1.5 rounded-md surface-inset px-2.5 py-1.5 text-xs surface-muted"
                      key={userId}>
                      <span className="max-w-64 truncate font-medium" title={selectedUserLabel(userId)}>{selectedUserLabel(userId)}</span>
                      <span className="shrink-0 surface-muted">#{userId}</span>
                      {selectedUsers.value[userId]?.deleted ? <span className="shrink-0 surface-muted">{t("admin.settings.openaiFastPolicy.userDeleted")}</span> : null}
                      <button className="shrink-0 rounded hover:text-red-600 dark:hover:text-red-400 surface-control surface-muted"
                        type="button"
                        aria-label={t('admin.settings.openaiFastPolicy.removeUser')}
                        title={t('admin.settings.openaiFastPolicy.removeUser')}
                        onClick={($event: any) => removeUser(userId)}><Icon name="x" size="xs" strokeWidth={2} /></button>
                    </span>))}
                </div> : null}
              <div className="relative">
                <Icon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" name="search" size="sm" />
                <input className="input input-sm w-full pl-9"
                  type="text"
                  autoComplete="off"
                  placeholder={t('admin.settings.openaiFastPolicy.userSearchPlaceholder')}
                  onInput={debounceSearch}
                  onFocus={($event: any) => showDropdown.value = true}
                  value={searchQuery.value ?? ''}
                  onChange={($event: any) => { searchQuery.value = $event.target.value }} />
              </div>
              {showDropdown.value && searchQuery.value.trim() ? <div className="absolute z-50 mt-1 max-h-60 w-full space-y-0.5 overflow-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
                  {searchLoading.value ? <div className="px-4 py-3 text-sm surface-muted">{t("common.loading")}</div> : availableResults.value.length === 0 ? <div className="px-4 py-3 text-sm surface-muted">{t("admin.settings.openaiFastPolicy.userSearchEmpty")}</div> : <Fragment>{vFor(availableResults.value, (user) => (<button className="flex w-full items-center justify-between gap-3 rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control"
                          type="button"
                          onClick={($event: any) => selectUser(user)}
                          key={user.id}>
                          <span className="min-w-0 truncate font-medium text-gray-900 dark:text-white">
                            {user.email}
                            {" "}
                            {user.deleted ? <span className="ml-1 text-xs font-normal surface-muted">{t("admin.settings.openaiFastPolicy.userDeleted")}</span> : null}
                          </span>
                          <span className="shrink-0 text-xs surface-muted">#{user.id}</span>
                        </button>))}</Fragment>}
                </div> : null}
            </div>
    </>
  )
}
