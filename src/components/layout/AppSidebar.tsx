import { Fragment, useState } from "react"
import { ArrowRight, ChevronDown } from "lucide-react"
import { NavLink, useLocation } from "react-router-dom"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { NavBadge } from "@/components/layout/NavBadge"
import { Separator } from "@/components/ui/separator"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { useAuthStore } from "@/data/auth"
import { navBadgeKeyForPath, useNavBadges, type NavBadge as NavBadgeValue } from "@/data/nav-badges"
import { canAccessScreenPath } from "@/data/screen-permissions"
import { usePendingUserCount } from "@/data/users-admin"
import { cn } from "@/lib/utils"
import { navigationGroups, type NavigationItem } from "@/routes/route-config"

interface AppSidebarProps {
  collapsed: boolean
  mobileOpen: boolean
  onMobileClose: () => void
  onToggleCollapsed: () => void
}

interface SidebarLinkProps {
  item: NavigationItem
  collapsed: boolean
  onNavigate: (path: string) => void
  active?: boolean
  badge?: NavBadgeValue
}

function SidebarLink({ item, collapsed, onNavigate, active = false, badge }: SidebarLinkProps) {
  const link = (
    <NavLink
      to={item.path}
      end={item.path === "/"}
      onClick={() => onNavigate(item.path)}
      data-active={active ? "true" : undefined}
      className="nav-glass group flex h-10 items-center gap-2.5 rounded-[12px] pl-2 pr-3 text-[11.5px] text-[var(--sidebar-foreground)] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--sidebar-ring)]"
    >
      <span className="nav-glass-icon relative flex size-7 shrink-0 items-center justify-center rounded-[8px]">
        <item.icon aria-hidden="true" className="size-4" />
        {/* 접으면 라벨이 사라져 알약이 보이지 않는다. 아이콘 어깨에 점만 남긴다. */}
        {collapsed && badge ? (
          <NavBadge kind={badge.kind} count={badge.count} dot className="absolute -right-0.5 -top-0.5" />
        ) : null}
      </span>
      <span
        className={cn(
          "nav-glass-label whitespace-nowrap transition-opacity duration-500 [transition-timing-function:cubic-bezier(0.83,0,0.17,1)] motion-reduce:transition-none",
          collapsed ? "opacity-0" : "opacity-100",
        )}
      >
        {item.label}
      </span>
      {/* 제목 바로 옆에 붙인다. 오른쪽 끝으로 밀면 이름과 떨어져 무엇의 숫자인지 흐려진다. */}
      {!collapsed && badge ? <NavBadge kind={badge.kind} count={badge.count} className="-ml-1" /> : null}
      {!collapsed ? <ArrowRight aria-hidden="true" className="nav-glass-arrow ml-auto size-3.5 shrink-0" /> : null}
    </NavLink>
  )

  if (!collapsed) return link

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  )
}

/** 그 경로를 가진 상위 항목의 path. 상위 자신이거나 하위 중 하나면 그 묶음이다. */
function parentPathForNavigation(path: string): string | null {
  for (const group of navigationGroups) {
    for (const item of group.items) {
      if (!item.children) continue
      if (item.path === path || item.children.some((child) => child.path === path)) return item.path
    }
  }
  return null
}

export function AppSidebar({ collapsed, mobileOpen, onMobileClose, onToggleCollapsed }: AppSidebarProps) {
  const location = useLocation()
  const isOwner = useAuthStore((state) => state.isOwner)
  const screenPermissions = useAuthStore((state) => state.screenPermissions)
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({})
  const [revealed, setRevealed] = useState(false)
  const badges = useNavBadges()
  const pendingUsers = usePendingUserCount(isOwner)
  // 하위 메뉴(children)에는 달지 않는다. 상위 항목만 센다.
  const badgeOf = (path: string): NavBadgeValue | undefined => {
    // SETTING 뱃지는 승인 전까지 남는 대기 건수다.
    if (path === "/setting") return pendingUsers ? { kind: "count", count: pendingUsers } : undefined
    const key = navBadgeKeyForPath(path)
    return key ? badges[key] : undefined
  }
  const visibleNavigationGroups = navigationGroups
    .map((group) => ({
      ...group,
      // ownerOnly 항목은 화면 권한을 주더라도 소유자에게만 보인다.
      items: group.items
        .filter((item) => item.ownerOnly ? isOwner : isOwner || canAccessScreenPath(item.path, screenPermissions))
        // 하위 메뉴도 같은 판정을 받는다. PROGRESS OVERVIEW는 상위 DD MASTER와 권한 키가 다르다(R364).
        .map((item) => item.children
          ? { ...item, children: item.children.filter((child) => isOwner || canAccessScreenPath(child.path, screenPermissions)) }
          : item),
    }))
    .filter((group) => group.items.length > 0)

  const expanded = !collapsed || revealed || mobileOpen
  const showCollapsed = !expanded
  const overlay = collapsed && revealed
  const closeReveal = () => {
    setRevealed(false)
  }
  const handleNavigate = (path: string) => {
    onMobileClose()
    setRevealed(false)
    // 고른 항목이 속한 묶음은 열어 둔다. 그 밖으로 옮길 때만 접는다(R365).
    const keep = parentPathForNavigation(path)
    setOpenMap((current) => (keep && current[keep] ? { [keep]: true } : {}))
  }

  return (
    <TooltipProvider delayDuration={150}>
      <button
        type="button"
        aria-label="사이드바 닫기"
        onClick={onMobileClose}
        className={cn(
          "fixed inset-0 z-30 bg-[color-mix(in_srgb,var(--foreground)_20%,transparent)] transition-opacity lg:hidden motion-reduce:transition-none",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        id="app-sidebar"
        aria-label="주 메뉴"
        onMouseEnter={() => setRevealed(true)}
        onMouseLeave={closeReveal}
        onFocusCapture={() => setRevealed(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) closeReveal()
        }}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-72 -translate-x-full flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] text-[var(--sidebar-foreground)] transition-[width,transform,box-shadow] duration-500 [transition-timing-function:cubic-bezier(0.83,0,0.17,1)] motion-reduce:transition-none lg:translate-x-0",
          showCollapsed && "lg:w-20",
          overlay && "lg:shadow-[0_1.25rem_3rem_-1rem_rgba(0,0,0,0.45)]",
          mobileOpen && "translate-x-0",
        )}
      >
        <div className="relative flex h-16 shrink-0 items-center gap-3 border-b border-[var(--sidebar-border)] px-5">
          <Avatar className="size-9">
            <AvatarFallback className="bg-linear-to-br from-[var(--chart-1)] to-[var(--chart-2)] font-semibold text-[var(--sidebar-primary-foreground)]">
              F
            </AvatarFallback>
          </Avatar>
          <div
            className={cn(
              "min-w-0 transition-opacity duration-500 [transition-timing-function:cubic-bezier(0.83,0,0.17,1)] motion-reduce:transition-none",
              showCollapsed ? "opacity-0" : "opacity-100",
            )}
          >
            <p className="truncate text-sm font-semibold text-[var(--sidebar-accent-foreground)]">FABRIC R&amp;D</p>
            <p className="truncate text-xs text-[var(--muted-foreground)]">통합원단부 3팀</p>
          </div>
          <button
            type="button"
            aria-label={collapsed ? "사이드바 고정" : "사이드바 자동 숨김"}
            title={collapsed ? "사이드바 고정" : "사이드바 자동 숨김"}
            onClick={onToggleCollapsed}
            className={cn(
              "absolute top-1/2 hidden size-8 -translate-y-1/2 items-center justify-center rounded-[var(--radius)] text-sm outline-none transition-[background-color,opacity] duration-[var(--t-fast)] hover:bg-[color-mix(in_srgb,var(--sidebar-accent)_60%,transparent)] focus-visible:ring-[3px] focus-visible:ring-[var(--sidebar-ring)] motion-reduce:transition-none lg:flex",
              showCollapsed ? "right-1 opacity-0" : "right-2 opacity-100",
            )}
          >
            <span aria-hidden="true">{collapsed ? "📌" : "◀️"}</span>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5">
          {visibleNavigationGroups.map((group, groupIndex) => (
            <section
              key={group.label}
              aria-label={group.label}
              style={{ "--nav-accent": group.accent } as React.CSSProperties}
              className={cn(groupIndex > 0 && "mt-4 border-t border-[var(--sidebar-border)] pt-4")}
            >
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  if (!item.children) {
                    return <SidebarLink key={item.path} item={item} collapsed={showCollapsed} onNavigate={handleNavigate} badge={badgeOf(item.path)} />
                  }

                  const isParentActive = location.pathname === item.path || item.children.some((child) => location.pathname === child.path)
                  // 하위 메뉴는 화살표를 눌렀을 때만 연다. 현재 경로에 맞춰 자동으로 펼치지 않는다(사용자 요청).
                  const isOpen = openMap[item.path] ?? false

                  return (
                    <Fragment key={item.path}>
                      <div className="flex items-center gap-1">
                        <div className="min-w-0 flex-1">
                          <SidebarLink item={item} collapsed={showCollapsed} onNavigate={handleNavigate} active={isParentActive} badge={badgeOf(item.path)} />
                        </div>
                        {!showCollapsed ? (
                          <button
                            type="button"
                            aria-label={`${item.label} 하위 메뉴`}
                            aria-expanded={isOpen}
                            onClick={() => setOpenMap((current) => ({ ...current, [item.path]: !isOpen }))}
                            className={cn(
                              "flex size-9 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted-foreground)] outline-none transition-colors duration-[var(--t-fast)] hover:bg-[color-mix(in_srgb,var(--nav-accent)_12%,transparent)] hover:text-[var(--nav-accent)] focus-visible:ring-[3px] focus-visible:ring-[var(--sidebar-ring)] motion-reduce:transition-none",
                              isParentActive && "text-[var(--nav-accent)]",
                            )}
                          >
                            <ChevronDown
                              aria-hidden="true"
                              className={cn(
                                "size-4 transition-transform duration-[var(--t-fast)] motion-reduce:transition-none",
                                isOpen && "rotate-180",
                              )}
                            />
                          </button>
                        ) : null}
                      </div>
                      {!showCollapsed ? (
                        <div
                          aria-hidden={!isOpen}
                          className={cn(
                            "grid transition-[grid-template-rows,opacity] duration-[var(--t-fast)] motion-reduce:transition-none",
                            isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                          )}
                        >
                          <div className="overflow-hidden">
                            <div className="ml-5 space-y-0.5 border-l border-[color-mix(in_srgb,var(--nav-accent)_30%,var(--sidebar-border))] py-0.5 pl-3">
                              {item.children.map((child) => (
                                <NavLink
                                  key={child.path}
                                  to={child.path}
                                  end
                                  onClick={() => handleNavigate(child.path)}
                                  tabIndex={isOpen ? undefined : -1}
                                  className="nav-glass block rounded-[10px] px-3 py-1.5 text-[11px] text-[var(--muted-foreground)] [--nav-origin:10px_50%] outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--sidebar-ring)]"
                                >
                                  <span className="nav-glass-label">{child.label}</span>
                                </NavLink>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </Fragment>
                  )
                })}
              </div>
            </section>
          ))}
        </nav>

        <div className="p-3">
          <Separator className="mb-3 bg-[var(--sidebar-border)]" />
          <div className="flex items-center gap-3 rounded-[var(--radius)] p-2">
            <Avatar className="size-8">
              <AvatarFallback className="text-xs font-semibold">F</AvatarFallback>
            </Avatar>
            <div
              className={cn(
                "min-w-0 transition-opacity duration-500 [transition-timing-function:cubic-bezier(0.83,0,0.17,1)] motion-reduce:transition-none",
                showCollapsed ? "opacity-0" : "opacity-100",
              )}
            >
              <p className="truncate text-sm font-medium">FABRIC R&amp;D</p>
              <p className="truncate text-xs text-[var(--muted-foreground)]">통합원단부 3팀</p>
            </div>
          </div>
        </div>
      </aside>
    </TooltipProvider>
  )
}
