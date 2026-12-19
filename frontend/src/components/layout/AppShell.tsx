import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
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
  } = useNotifications();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  const role = user?.role ?? "student";
  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(role));
  const bottomNavItems = visibleItems.slice(0, 4);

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
    <div className="flex min-h-screen w-full bg-[#F8F7F4] text-[#0B1F3A] overflow-x-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#0B1F3A] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:ring-2 focus:ring-[#F59E0B]"
      >
        {t("a11y.skipToContent")}
      </a>
      {/* Desktop Ink Navy Sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col bg-[#0B1F3A] text-white border-r border-white/10">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-white/10">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F59E0B] text-[#0B1F3A]">
            <MapPin className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-base font-bold tracking-tight">
              {t("brand.name")}
            </p>
            <p className="truncate text-xs text-white/75">
              {t("brand.tagline")}
            </p>
          </div>
        </div>

        <nav aria-label={t("nav.menu")} className="flex-1 space-y-1 px-3 py-4">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/student" || item.to === "/faculty" || item.to === "/management"}
                className={({ isActive }) =>
                  `group relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${
                    isActive
                      ? "bg-white/10 text-white"
                      : "text-white/80 hover:bg-white/5 hover:text-white"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#F59E0B]"
                      />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? "text-[#F59E0B]" : "text-white/75 group-hover:text-white"
                      }`}
                    />
                    <span className="truncate">{t(item.labelKey)}</span>
                    {item.to === "/student/notifications" && unreadCount > 0 && (
                      <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F59E0B] px-1.5 text-[10px] font-bold text-[#0B1F3A]">
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="rounded-xl bg-white/5 px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-white">
              {user?.name}
            </p>
            <p className="truncate text-xs text-white/75">
              {t(`roles.${role}`)}
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-[#0B1F3A]/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-64 max-w-[80vw] flex-col bg-[#0B1F3A] text-white shadow-xl">
            <div className="flex items-center justify-between px-4 py-4 border-b border-white/10">
              <span className="text-base font-bold">{t("brand.name")}</span>
              <button
                type="button"
                aria-label={t("nav.closeMenu")}
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/student" || item.to === "/faculty" || item.to === "/management"}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                        isActive ? "bg-white/10 text-white" : "text-white/80"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#F59E0B]"
                          />
                        )}
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t(item.labelKey)}</span>
                    {item.to === "/student/notifications" && unreadCount > 0 && (
                      <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F59E0B] px-1.5 text-[10px] font-bold text-[#0B1F3A]">
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-3">
              <LanguageSwitcher variant="dark" />
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#0B1F3A]/10 bg-white px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label={t("nav.menu")}
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#0B1F3A]/15 text-[#0B1F3A] md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base sm:text-lg font-semibold text-[#0B1F3A]">
              {title}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden sm:block">
              <LanguageSwitcher />
            </div>

            <button
              type="button"
              aria-label={t("a11y.helpTour")}
              onClick={() => setTourOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#0B1F3A]/15 bg-[#F8F7F4] text-[#0B1F3A] hover:bg-[#0B1F3A]/5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
            >
              <HelpCircle className="h-4 w-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                aria-expanded={notifOpen}
                aria-label={`${t("topbar.notifications")} (${t("topbar.unreadCount", { count: unreadCount })})`}
                onClick={toggleNotifications}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#0B1F3A]/15 bg-[#F8F7F4] text-[#0B1F3A] hover:bg-[#0B1F3A]/5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F59E0B] px-1 text-[10px] font-bold text-[#0B1F3A]">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label={t("notificationsPanel.title")}
                  className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-[#0B1F3A]/15 bg-white shadow-xl z-50"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#0B1F3A]/10 px-4 py-3">
                    <h2 className="text-sm font-semibold text-[#0B1F3A]">
                      {t("notificationsPanel.title")}
                    </h2>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleMarkAllRead()}
                          className="text-[11px] font-semibold text-[#0B1F3A] underline cursor-pointer"
                        >
                          {t("notificationsPage.markAllRead")}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={t("common.close")}
                        onClick={() => setNotifOpen(false)}
                        className="rounded-lg p-1 text-[#0B1F3A] hover:bg-[#0B1F3A]/5 cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#0B1F3A]/10">
                    {notifsLoading && (
                      <div className="flex items-center justify-center py-6">
                        <Spinner size="sm" />
                      </div>
                    )}
                    {!notifsLoading && notifsError && (
                      <p className="p-4 text-xs text-[#B91C1C]">
                        {t("notificationsPanel.loadError")}
                      </p>
                    )}
                    {!notifsLoading && !notifsError && notifs.length === 0 && (
                      <p className="p-4 text-xs text-[#475569]">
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
                          className={`w-full text-left px-4 py-3 transition-colors hover:bg-[#F8F7F4] cursor-pointer ${
                            item.is_read ? "opacity-75" : "bg-[#FFFBEB]/60"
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
                          <p className="mt-1 text-xs text-[#334155] line-clamp-2">
                            {item.body}
                          </p>
                          <p className="mt-1 text-[11px] text-[#64748B]">
                            {formatDateTime(item.created_at)}
                          </p>
                        </button>
                      ))}
                  </div>
                  {role === "student" && (
                    <div className="border-t border-[#0B1F3A]/10 px-4 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate("/student/notifications");
                        }}
                        className="text-xs font-semibold text-[#0B1F3A] underline cursor-pointer"
                      >
                        {t("notificationsPanel.viewAll")}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div
              className="hidden sm:flex items-center gap-2 rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] px-2.5 py-1.5"
              title={t("topbar.signedInAs", { name: user?.name ?? "" })}
            >
              <span className="max-w-28 truncate text-xs font-semibold text-[#0B1F3A]">
                {user?.name}
              </span>
              <Badge tone="amber">{t(`roles.${role}`)}</Badge>
            </div>

            <button
              type="button"
              aria-label={t("topbar.logout")}
              onClick={handleLogout}
              className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border border-[#0B1F3A]/15 px-2.5 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-[#0B1F3A]/5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden lg:inline">{t("topbar.logout")}</span>
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 focus:outline-none">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (< 768px) */}
      <nav
        aria-label={t("nav.menu")}
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-white/10 bg-[#0B1F3A] px-1 py-1 md:hidden"
      >
        {bottomNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/student" || item.to === "/faculty" || item.to === "/management"}
              className={({ isActive }) =>
                `flex min-h-10 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-medium ${
                  isActive ? "text-[#F59E0B]" : "text-white/80"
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
