import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Award,
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  Calendar,
  CheckSquare,
  ClipboardList,
  Compass,
  FileText,
  FileUp,
  HelpCircle,
  Home,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import {
  resolveNotificationLink,
  useNotifications,
} from "../../context/NotificationContext";
import type { NotificationItem } from "../../types/academics";
import type { UserRole } from "../../types/auth";
import { formatDateTime } from "../../utils/date";
import { Badge, LanguageSwitcher, Spinner } from "../ui";
import { OnboardingTour } from "../OnboardingTour";

interface NavItem {
  to: string;
  labelKey: string;
  icon: typeof Home;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: "/student", labelKey: "nav.studentHome", icon: Home, roles: ["student"] },
  { to: "/faculty", labelKey: "nav.facultyHome", icon: Home, roles: ["faculty"] },
  {
    to: "/management",
    labelKey: "nav.managementHome",
    icon: Briefcase,
    roles: ["management", "admin"],
  },
  {
    to: "/assistant",
    labelKey: "nav.assistant",
    icon: Bot,
    roles: ["student", "faculty", "management", "admin"],
  },
  {
    to: "/services",
    labelKey: "nav.services",
    icon: FileText,
    roles: ["student", "faculty", "management", "admin"],
  },
  {
    to: "/navigation",
    labelKey: "nav.navigation",
    icon: Compass,
    roles: ["student", "faculty", "management", "admin"],
  },
  {
    to: "/student/attendance",
    labelKey: "nav.attendance",
    icon: CheckSquare,
    roles: ["student"],
  },
  {
    to: "/student/timetable",
    labelKey: "nav.timetable",
    icon: Calendar,
    roles: ["student"],
  },
  {
    to: "/student/assignments",
    labelKey: "nav.assignments",
    icon: ClipboardList,
    roles: ["student"],
  },
  {
    to: "/student/materials",
    labelKey: "nav.materials",
    icon: BookOpen,
    roles: ["student"],
  },
  {
    to: "/student/notes",
    labelKey: "nav.notes",
    icon: NotebookPen,
    roles: ["student"],
  },
  {
    to: "/student/certificates",
    labelKey: "nav.myCertificates",
    icon: Award,
    roles: ["student"],
  },
  {
    to: "/faculty/certificates",
    labelKey: "nav.certificateVerification",
    icon: ShieldCheck,
    roles: ["faculty", "management", "admin"],
  },
  {
    to: "/student/notices",
    labelKey: "nav.notices",
    icon: Megaphone,
    roles: ["student", "faculty", "management", "admin"],
  },
  {
    to: "/student/notifications",
    labelKey: "nav.notifications",
    icon: Bell,
    roles: ["student"],
  },
  {
    to: "/management/notices",
    labelKey: "nav.manageNotices",
    icon: Megaphone,
    roles: ["management", "admin"],
  },
  {
    to: "/management/import",
    labelKey: "nav.importPdf",
    icon: FileUp,
    roles: ["management", "admin"],
  },
  {
    to: "/admin/audit",
    labelKey: "nav.audit",
    icon: ShieldCheck,
    roles: ["admin"],
  },
];

const ROLE_BADGE_STYLE: Record<UserRole, string> = {
  student: "bg-[#1D4ED8]/25 text-[#93C5FD] border-[#3B82F6]/30",
  faculty: "bg-[#059669]/25 text-[#6EE7B7] border-[#10B981]/30",
  management: "bg-[#F5B700]/20 text-[#FCD34D] border-[#F5B700]/30",
  admin: "bg-[#EA580C]/25 text-[#FDBA74] border-[#F97316]/30",
};

interface AppShellProps {
  title: string;
  children: ReactNode;
}

export function AppShell({ title, children }: AppShellProps) {
  const { user, logout } = useAuth();
  const {
    notifications: notifs,
    unreadCount,
    loading: notifsLoading,
    error: notifsError,
    loadNotifications,
    markRead,
    markAllRead,
    enableBrowserNotifications,
  } = useNotifications();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const role = user?.role ?? "student";
  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(role));
  const bottomNavItems = visibleItems.slice(0, 4);

  const initials = (user?.name ?? "?")
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  useEffect(() => {
    if (!user?.id) return;
    const key = `campus360_tour_${user.id}`;
    try {
      if (!localStorage.getItem(key)) {
        setTourOpen(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, [user?.id]);

  const closeTour = () => {
    setTourOpen(false);
    if (user?.id) {
      try {
        localStorage.setItem(`campus360_tour_${user.id}`, "seen");
      } catch {
        // Ignore storage errors
      }
    }
  };

  const toggleNotifications = () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) {
      void loadNotifications();
      void enableBrowserNotifications();
    }
  };

  const handleNotifClick = async (notif: NotificationItem) => {
    if (!notif.is_read) {
      try {
        await markRead(notif.id);
      } catch {
        // Keep current state on error
      }
    }
    const target = resolveNotificationLink(notif);
    setNotifOpen(false);
    if (target) {
      navigate(target);
    } else if (role === "student") {
      navigate("/student/notifications");
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllRead();
    } catch {
      // Silent fallback
    }
  };

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="flex min-h-screen w-full bg-[#F4F6FA] text-[#0B1F3A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#0B1F3A] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:ring-2 focus:ring-[#F5B700]"
      >
        {t("a11y.skipToContent")}
      </a>

      {/* Desktop Deep Navy Sidebar */}
      <aside
        className={`hidden md:flex md:shrink-0 md:flex-col bg-[#0B1F3A] text-white border-r border-white/10 transition-[width] duration-200 ease-out sticky top-0 h-screen ${
          collapsed ? "md:w-[78px]" : "md:w-[252px]"
        }`}
      >
        {/* Brand Header */}
        <div
          className={`flex items-center border-b border-white/10 py-5 ${
            collapsed ? "justify-center px-2" : "justify-between px-5"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8] to-[#2563EB] text-white shadow-[0_6px_18px_rgba(29,78,216,0.45)] ring-1 ring-white/20">
              <MapPin className="h-5 w-5" />
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#F5B700] ring-2 ring-[#0B1F3A]"
              />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold tracking-tight text-white">
                  {t("brand.name")}
                </p>
                <p className="truncate text-[11px] font-medium text-[#93A8C7]">
                  {t("brand.tagline")}
                </p>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              className="rounded-lg p-1.5 text-[#93A8C7] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav
          aria-label={t("nav.menu")}
          className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        >
          {collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              className="mb-2 flex w-full items-center justify-center rounded-xl py-2 text-[#93A8C7] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={collapsed ? t(item.labelKey) : undefined}
                end={
                  item.to === "/student" ||
                  item.to === "/faculty" ||
                  item.to === "/management"
                }
                className={({ isActive }) =>
                  `group relative flex items-center rounded-xl py-2.5 text-[13.5px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B700] ${
                    collapsed ? "justify-center px-2" : "gap-3 px-3.5"
                  } ${
                    isActive
                      ? "bg-[#132C52] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                      : "text-[#B6C4D8] font-medium hover:bg-white/[0.07] hover:text-white"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#F5B700]"
                      />
                    )}
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                        isActive
                          ? "text-[#F5B700]"
                          : "text-[#8BA0BE] group-hover:text-white"
                      }`}
                    />
                    {!collapsed && (
                      <span className="truncate">{t(item.labelKey)}</span>
                    )}
                    {item.to === "/student/notifications" && unreadCount > 0 && (
                      <span
                        className={`${
                          collapsed
                            ? "absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#F5B700]"
                            : "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F5B700] px-1.5 text-[10px] font-bold text-[#0B1F3A]"
                        }`}
                      >
                        {!collapsed && (unreadCount > 99 ? "99+" : unreadCount)}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* User Profile & Sign Out */}
        <div className="border-t border-white/10 p-3">
          <div
            className={`flex items-center rounded-2xl bg-[#0F2A4D] border border-white/10 ${
              collapsed ? "justify-center p-2" : "gap-3 p-3"
            }`}
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#1D4ED8] to-[#3B82F6] text-xs font-bold text-white ring-2 ring-[#F5B700]/40"
            >
              {initials}
            </span>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-white">
                  {user?.name}
                </p>
                <span
                  className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ROLE_BADGE_STYLE[role]}`}
                >
                  {t(`roles.${role}`)}
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title={t("topbar.logout")}
            className={`mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 py-2 text-xs font-semibold text-[#C8D5E6] hover:bg-white/10 hover:text-white transition-colors cursor-pointer ${
              collapsed ? "px-2" : "px-3"
            }`}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!collapsed && <span>{t("topbar.logout")}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="modal-backdrop fixed inset-0"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-72 max-w-[82vw] flex-col bg-[#0B1F3A] text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1D4ED8] text-white">
                  <MapPin className="h-4 w-4" />
                </div>
                <span className="text-base font-bold">{t("brand.name")}</span>
              </div>
              <button
                type="button"
                aria-label={t("nav.closeMenu")}
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B700]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={
                      item.to === "/student" ||
                      item.to === "/faculty" ||
                      item.to === "/management"
                    }
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                        isActive
                          ? "bg-[#132C52] text-white font-semibold"
                          : "text-[#B6C4D8] hover:bg-white/10 hover:text-white"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#F5B700]"
                          />
                        )}
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? "text-[#F5B700]" : "text-[#8BA0BE]"
                          }`}
                        />
                        <span className="truncate">{t(item.labelKey)}</span>
                        {item.to === "/student/notifications" && unreadCount > 0 && (
                          <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F5B700] px-1.5 text-[10px] font-bold text-[#0B1F3A]">
                            {unreadCount > 99 ? "99+" : unreadCount}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>
            <div className="space-y-3 border-t border-white/10 p-4">
              <LanguageSwitcher variant="dark" />
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>{t("topbar.logout")}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white/90 px-4 py-3 backdrop-blur-md sm:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label={t("nav.menu")}
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#0B1F3A] md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base sm:text-lg font-bold tracking-tight text-[#0B1F3A]">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <div className="hidden sm:block">
              <LanguageSwitcher />
            </div>

            <button
              type="button"
              aria-label={t("a11y.helpTour")}
              onClick={() => setTourOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:border-[#CBD5E1] hover:bg-white hover:text-[#0B1F3A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              <HelpCircle className="h-4 w-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                aria-expanded={notifOpen}
                aria-label={`${t("topbar.notifications")} (${t("topbar.unreadCount", { count: unreadCount })})`}
                onClick={toggleNotifications}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:border-[#CBD5E1] hover:bg-white hover:text-[#0B1F3A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label={t("notificationsPanel.title")}
                  className="fixed right-4 left-4 top-16 sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80 sm:absolute rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_18px_42px_rgba(11,31,58,0.14)] z-50 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
                    <h2 className="text-sm font-bold text-[#0B1F3A]">
                      {t("notificationsPanel.title")}
                    </h2>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleMarkAllRead()}
                          className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          {t("notificationsPage.markAllRead")}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={t("common.close")}
                        onClick={() => setNotifOpen(false)}
                        className="rounded-lg p-1 text-[#475569] hover:bg-[#E2E8F0] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#F1F5F9]">
                    {notifsLoading && (
                      <div className="flex items-center justify-center py-6">
                        <Spinner size="sm" />
                      </div>
                    )}
                    {!notifsLoading && notifsError && (
                      <p className="p-4 text-xs text-[#DC2626]">
                        {t("notificationsPanel.loadError")}
                      </p>
                    )}
                    {!notifsLoading && !notifsError && notifs.length === 0 && (
                      <p className="p-4 text-xs text-[#64748B]">
                        {t("notificationsPanel.empty")}
                      </p>
                    )}
                    {!notifsLoading &&
                      !notifsError &&
                      notifs.slice(0, 8).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => void handleNotifClick(item)}
                          className={`w-full text-left px-4 py-3 transition-colors hover:bg-[#F8FAFC] cursor-pointer ${
                            item.is_read ? "opacity-75" : "bg-[#EFF6FF]/60"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-[#0B1F3A]">
                              {item.title}
                            </p>
                            {!item.is_read && (
                              <Badge tone="amber">
                                {t("notificationsPanel.unreadTag")}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-[#475569] line-clamp-2">
                            {item.body}
                          </p>
                          <p className="mt-1 text-[11px] text-[#94A3B8]">
                            {formatDateTime(item.created_at)}
                          </p>
                        </button>
                      ))}
                  </div>
                  {role === "student" && (
                    <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate("/student/notifications");
                        }}
                        className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        {t("notificationsPanel.viewAll")}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div
              className="hidden sm:flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5"
              title={t("topbar.signedInAs", { name: user?.name ?? "" })}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0B1F3A] text-[10px] font-bold text-[#F5B700]">
                {initials}
              </span>
              <span className="max-w-28 truncate text-xs font-semibold text-[#0B1F3A]">
                {user?.name}
              </span>
              <Badge tone="navy">{t(`roles.${role}`)}</Badge>
            </div>

            <button
              type="button"
              aria-label={t("topbar.logout")}
              onClick={handleLogout}
              className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#991B1B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden lg:inline">{t("topbar.logout")}</span>
            </button>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8 focus:outline-none"
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (< 768px) */}
      <nav
        aria-label={t("nav.menu")}
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-[#E2E8F0] bg-white/95 backdrop-blur px-1 py-1.5 shadow-[0_-4px_20px_rgba(11,31,58,0.06)] md:hidden"
      >
        {bottomNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={
                item.to === "/student" ||
                item.to === "/faculty" ||
                item.to === "/management"
              }
              className={({ isActive }) =>
                `flex min-h-10 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors ${
                  isActive
                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                    : "text-[#64748B]"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="max-w-full truncate">{t(item.labelKey)}</span>
            </NavLink>
          );
        })}
      </nav>
      <OnboardingTour open={tourOpen} onClose={closeTour} />
    </div>
  );
}
