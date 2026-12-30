/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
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
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const containerRef = useRef<HTMLElement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SimpleUser[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedUsers, setSelectedUsers] = useState<Record<number, SimpleUser>>({});
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSequence = useRef(0);

  const selectedUserIds = Array.from(new Set(props.modelValue.filter((id) => Number.isInteger(id) && id > 0)));

  const availableResults = (() => {
    const selected = new Set(selectedUserIds);
    return searchResults
      .filter((user) => !selected.has(user.id))
      .sort((a, b) => Number(a.deleted) - Number(b.deleted));
  })();

  function selectedUserLabel(userId: number): string {
    return selectedUsers[userId]?.email ||
      t("admin.settings.openaiFastPolicy.userIdFallback", { id: userId });
  }

  const clearPendingSearch = useCallback((): void => {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
    searchSequence.current += 1;
  }, []);

  function debounceSearch(queryValue: string): void {
    clearPendingSearch();
    const query = queryValue.trim();
    setShowDropdown(true);
    if (!query) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    const sequence = searchSequence.current;
    searchTimer.current = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const results = await adminAPI.usage.searchUsers(query);
        if (sequence === searchSequence.current) {
          setSearchResults(Array.isArray(results) ? results : []);
        }
      } catch {
        if (sequence === searchSequence.current) {
          setSearchResults([]);
        }
      } finally {
        if (sequence === searchSequence.current) {
          setSearchLoading(false);
        }
      }
    }, 300);
  }

  function selectUser(user: SimpleUser): void {
    setSelectedUsers(current => ({ ...current, [user.id]: user }));
    emit("update:modelValue", [...selectedUserIds, user.id]);
    clearPendingSearch();
    setSearchQuery("");
    setSearchResults([]);
    setSearchLoading(false);
    setShowDropdown(false);
  }

  function removeUser(userId: number): void {
    emit(
      "update:modelValue",
      selectedUserIds.filter((id) => id !== userId),
    );
  }

  async function hydrateSelectedUsers(userIds: number[]): Promise<void> {
    const missing = userIds.filter((id) => !selectedUsers[id]);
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

    setSelectedUsers(current => {
      const next = { ...current };
      for (const user of users) {
        if (user && propsRef.current.modelValue.includes(user.id)) {
          next[user.id] = user;
        }
      }
      return next;
    });
  }

  useEffect(() => {
    void hydrateSelectedUsers(selectedUserIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.modelValue]);

  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent): void => {
      const target = event.target as Node | null;
      if (target && !containerRef.current?.contains(target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("click", handleDocumentClick);
    return () => {
      clearPendingSearch();
      document.removeEventListener("click", handleDocumentClick);
    };
  }, [clearPendingSearch]);

  const bindContainerRef = useCallback((el: any) => { containerRef.current = el }, [])

  return (
    <>
      <div className={cls("relative", props.className)} ref={bindContainerRef}>
        {selectedUserIds.length > 0 ? <div className="mb-2 flex flex-wrap gap-2">
          {selectedUserIds.map((userId) => (<span className="inline-flex max-w-full items-center gap-1.5 rounded-md surface-inset px-2.5 py-1.5 text-xs surface-muted"
            key={userId}>
            <span className="max-w-64 truncate font-medium" title={selectedUserLabel(userId)}>{selectedUserLabel(userId)}</span>
            <span className="shrink-0 surface-muted">#{userId}</span>
            {selectedUsers[userId]?.deleted ? <span className="shrink-0 surface-muted">{t("admin.settings.openaiFastPolicy.userDeleted")}</span> : null}
            <button className="shrink-0 rounded hover:text-red-600 dark:hover:text-red-400 surface-control surface-muted"
              type="button"
              aria-label={t('admin.settings.openaiFastPolicy.removeUser')}
              title={t('admin.settings.openaiFastPolicy.removeUser')}
              onClick={() => removeUser(userId)}><Icon name="x" size="xs" strokeWidth={2} /></button>
          </span>))}
        </div> : null}
        <div className="relative">
          <Icon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" name="search" size="sm" />
          <input className="input input-sm w-full pl-9"
            type="text"
            autoComplete="off"
            placeholder={t('admin.settings.openaiFastPolicy.userSearchPlaceholder')}
            onFocus={() => setShowDropdown(true)}
            value={searchQuery ?? ''}
            onChange={($event: any) => {
              const value = $event.target.value;
              setSearchQuery(value);
              debounceSearch(value);
            }} />
        </div>
        {showDropdown && searchQuery.trim() ? <div className="absolute z-50 mt-1 max-h-60 w-full space-y-0.5 overflow-auto border border-[var(--surface-edge)] p-1 shadow-lg surface-panel">
          {searchLoading ? <div className="px-4 py-3 text-sm surface-muted">{t("common.loading")}</div> : availableResults.length === 0 ? <div className="px-4 py-3 text-sm surface-muted">{t("admin.settings.openaiFastPolicy.userSearchEmpty")}</div> : <Fragment>{availableResults.map((user) => (<button className="flex w-full items-center justify-between gap-3 rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control"
            type="button"
            onClick={() => selectUser(user)}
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
