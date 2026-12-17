import * as Popover from "@radix-ui/react-popover";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  Archive,
  BarChart3,
  Bell,
  CalendarDays,
  CheckCheck,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  FileText,
  Home,
  Keyboard,
  LayoutList,
  ListChecks,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  NotebookPen,
  Plus,
  ScrollText,
  Search,
  Settings,
  Sun,
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import type { TaskDefaults } from "@/components/TaskCreateDialog";
import { Avatar, Kbd, Menu, MenuItem, MenuLabel, MenuSeparator, Modal } from "@/components/ui";
import { LANG_LABELS, LANGS, setLanguage } from "@/i18n";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { relTime } from "@/lib/format";
import type { Lang, Notification } from "@/lib/types";
import { SearchDialog } from "./SearchDialog";
import { notificationText } from "./notifications";

// The create dialog pulls in the rich-text editor; load it on first use only.
const TaskCreateDialog = lazy(() => import("@/components/TaskCreateDialog").then((m) => ({ default: m.TaskCreateDialog })));

// ------------------------------------------------------------------ shell context
interface ShellCtx {
  createTask: (defaults?: TaskDefaults) => void;
  openSearch: () => void;
}
const Ctx = createContext<ShellCtx>({ createTask: () => {}, openSearch: () => {} });
export const useShell = () => useContext(Ctx);

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function readPref(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function applyTheme(mode: string) {
  const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export default function AppShell() {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(() => readPref("tracking.sidebar", "0") === "1");
  const [mobileNav, setMobileNav] = useState(false);
  const [search, setSearch] = useState(false);
  const [help, setHelp] = useState(false);
  const [create, setCreate] = useState<{ open: boolean; defaults?: TaskDefaults }>({ open: false });
  const [createLoaded, setCreateLoaded] = useState(false);
  const loc = useLocation();

  useEffect(() => setMobileNav(false), [loc.pathname]);

  const createTask = useCallback((defaults?: TaskDefaults) => {
    setCreateLoaded(true);
    setCreate({ open: true, defaults });
  }, []);
  const openSearch = useCallback(() => setSearch(true), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch(true);
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector("[role=dialog]")) return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        createTask();
      } else if (e.key === "?") {
        setHelp(true);
      } else if (e.key === "/") {
        e.preventDefault();
        setSearch(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createTask]);

  const toggle = () => {
    setCollapsed((c) => {
      writePref("tracking.sidebar", c ? "0" : "1");
      return !c;
    });
  };

  return (
    <Ctx.Provider value={{ createTask, openSearch }}>
      <div className="flex h-screen overflow-hidden">
        {/* desktop sidebar */}
        <aside className={clsx("hidden shrink-0 border-r border-line bg-surface transition-[width] md:block", collapsed ? "w-[52px]" : "w-[228px]")}>
          <Sidebar collapsed={collapsed} onToggle={toggle} />
        </aside>
        {/* mobile drawer */}
        {mobileNav && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileNav(false)} />
            <aside className="absolute inset-y-0 left-0 w-[240px] border-r border-line bg-surface">
              <Sidebar collapsed={false} onToggle={() => setMobileNav(false)} mobile />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <Header onMenu={() => setMobileNav(true)} onSearch={openSearch} onCreate={() => createTask()} onHelp={() => setHelp(true)} />
          <main id="main" className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1440px] px-4 py-4 lg:px-6">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      <SearchDialog open={search} onClose={() => setSearch(false)} />
      {createLoaded && (
        <Suspense fallback={null}>
          <TaskCreateDialog open={create.open} defaults={create.defaults} onClose={() => setCreate({ open: false })} />
        </Suspense>
      )}
      <Modal open={help} onClose={() => setHelp(false)} title={t("kbd.title")} width="max-w-sm">
        <dl className="space-y-2 text-sm">
          {[
            [["Ctrl", "K"], "kbd.search"],
            [["N"], "kbd.newTask"],
            [["Esc"], "kbd.close"],
            [["Ctrl", "Enter"], "kbd.submit"],
            [["?"], "kbd.help"],
          ].map(([keys, label]) => (
            <div key={label as string} className="flex items-center justify-between">
              <dt>{t(label as string)}</dt>
              <dd className="flex gap-1">
                {(keys as string[]).map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Modal>
    </Ctx.Provider>
  );
}

// ------------------------------------------------------------------ sidebar
function Sidebar({ collapsed, onToggle, mobile }: { collapsed: boolean; onToggle: () => void; mobile?: boolean }) {
  const { t } = useTranslation();
  const { isDirector } = useAuth();
  const approvals = useQuery({
    queryKey: ["approvals", "count"],
    queryFn: () => api.get<{ items: { mine: boolean }[] }>("approvals/"),
    select: (d) => d.items.filter((i) => i.mine).length,
    refetchInterval: 120_000,
  });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<{ app_name: string; division_name: string }>("settings/"), staleTime: 600_000 });

  const main = [
    { to: "/dashboard", icon: Home, label: "nav.overview" },
    { to: "/my-work", icon: ListChecks, label: "nav.myWork" },
    { to: "/tasks", icon: LayoutList, label: "nav.tasks" },
    { to: "/weekly-plan", icon: NotebookPen, label: "nav.weeklyPlan" },
    { to: "/approvals", icon: ClipboardCheck, label: "nav.approvals", badge: approvals.data },
    { to: "/documents", icon: FileText, label: "nav.documents" },
    { to: "/calendar", icon: CalendarDays, label: "nav.calendar" },
  ];
  const management = [
    { to: "/team", icon: Users, label: "nav.team" },
    { to: "/reports", icon: ScrollText, label: "nav.reports" },
    { to: "/analytics", icon: BarChart3, label: "nav.analytics" },
  ];
  const system = [
    { to: "/archive", icon: Archive, label: "nav.archive" },
    { to: "/settings", icon: Settings, label: "nav.settings" },
  ];

  return (
    <nav className="flex h-full flex-col" aria-label={t("nav.menu")}>
      <div className={clsx("flex h-12 items-center border-b border-line", collapsed ? "justify-center" : "justify-between px-3")}>
        {!collapsed && (
          <Link to="/dashboard" className="min-w-0">
            <div className="truncate text-sm font-bold tracking-[0.14em] text-brand">{settings.data?.app_name || "TRACKING"}</div>
          </Link>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-label={mobile ? t("common.close") : collapsed ? t("nav.expand") : t("nav.collapse")}
          title={mobile ? t("common.close") : collapsed ? t("nav.expand") : t("nav.collapse")}
          className="grid h-7 w-7 place-items-center rounded text-muted hover:bg-subtle hover:text-fg"
        >
          {mobile ? <X className="h-4 w-4" /> : collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <NavGroup items={main} collapsed={collapsed} />
        {isDirector && <NavGroup title={t("nav.management")} items={management} collapsed={collapsed} />}
        {!isDirector && <NavGroup title={t("nav.management")} items={[management[0]]} collapsed={collapsed} />}
        <NavGroup title={t("nav.system")} items={isDirector ? [...system, { to: "/audit", icon: ScrollText, label: "nav.audit" }] : system} collapsed={collapsed} />
      </div>
      {!collapsed && settings.data?.division_name && (
        <div className="border-t border-line px-3 py-2 text-2xs leading-4 text-muted">{settings.data.division_name}</div>
      )}
    </nav>
  );
}

function NavGroup({ title, items, collapsed }: { title?: string; items: { to: string; icon: typeof Home; label: string; badge?: number }[]; collapsed: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="mb-3">
      {title && !collapsed && <div className="px-2 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-muted/80">{title}</div>}
      {title && collapsed && <div className="mx-2 my-2 h-px bg-line" />}
      <ul className="space-y-0.5">
        {items.map((it) => (
          <li key={it.to}>
            <NavLink
              to={it.to}
              title={collapsed ? t(it.label) : undefined}
              className={({ isActive }) =>
                clsx(
                  "flex h-8 items-center gap-2.5 rounded px-2 text-sm",
                  collapsed && "justify-center",
                  isActive ? "bg-brand/[0.07] font-medium text-brand dark:bg-brand/15" : "text-fg/80 hover:bg-subtle hover:text-fg",
                )
              }
            >
              <it.icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="flex-1 truncate">{t(it.label)}</span>}
              {!collapsed && !!it.badge && <span className="rounded-full bg-accent px-1.5 text-2xs font-semibold leading-4 text-white">{it.badge}</span>}
              {collapsed && !!it.badge && <span className="absolute ml-5 -mt-4 h-2 w-2 rounded-full bg-accent" />}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ header
function Header({ onMenu, onSearch, onCreate, onHelp }: { onMenu: () => void; onSearch: () => void; onCreate: () => void; onHelp: () => void }) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [theme, setTheme] = useState(() => readPref("tracking.theme", "system"));

  const logout = useMutation({
    mutationFn: () => api.post("auth/logout/"),
    onSettled: () => {
      qc.clear();
      nav("/login", { replace: true });
    },
  });
  const changeLang = useMutation({
    mutationFn: (language: Lang) => api.patch("auth/me/", { language }),
    onMutate: (l) => setLanguage(l),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const chooseTheme = (m: string) => {
    setTheme(m);
    writePref("tracking.theme", m);
    applyTheme(m);
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 lg:px-4">
      <button type="button" onClick={onMenu} className="grid h-8 w-8 place-items-center rounded text-muted hover:bg-subtle md:hidden" aria-label={t("nav.menu")}>
        <MenuIcon className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onSearch}
        className="flex h-8 min-w-0 max-w-md flex-1 items-center gap-2 rounded border border-line bg-bg px-2.5 text-sm text-muted hover:border-muted/50"
      >
        <Search className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{t("header.search")}</span>
        <span className="ml-auto hidden gap-0.5 sm:flex">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex h-8 items-center gap-1.5 rounded bg-brand px-2.5 text-sm font-medium text-white hover:bg-brand/90 dark:text-bg"
          title={`${t("header.newTask")} (N)`}
        >
          <Plus className="h-4 w-4" />
          <span className="hidden sm:inline">{t("header.newTask")}</span>
        </button>
        <NotificationBell />
        <Menu
          trigger={
            <button type="button" className="ml-1 rounded-full" aria-label={me.full_name}>
              <Avatar user={me} size={28} />
            </button>
          }
        >
          <div className="px-2 py-1.5">
            <div className="truncate text-sm font-medium">{me.full_name}</div>
            <div className="truncate text-xs text-muted">{me.position || t(me.role === "director" ? "team.director" : "team.employee")}</div>
          </div>
          <MenuSeparator />
          <MenuItem icon={<UserIcon className="h-3.5 w-3.5" />} onSelect={() => nav("/settings")}>
            {t("header.profile")}
          </MenuItem>
          <MenuItem icon={<Keyboard className="h-3.5 w-3.5" />} onSelect={onHelp}>
            {t("kbd.title")}
          </MenuItem>
          <MenuSeparator />
          <MenuLabel>{t("header.language")}</MenuLabel>
          {LANGS.map((l) => (
            <MenuItem key={l} onSelect={() => changeLang.mutate(l)}>
              <span className={clsx("w-3", me.language === l ? "text-accent" : "text-transparent")}>●</span>
              {LANG_LABELS[l]}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuLabel>{t("header.theme")}</MenuLabel>
          {(
            [
              ["light", Sun, "header.light"],
              ["dark", Moon, "header.dark"],
              ["system", Monitor, "header.system"],
            ] as const
          ).map(([m, Icon, label]) => (
            <MenuItem key={m} icon={<Icon className={clsx("h-3.5 w-3.5", theme === m && "text-accent")} />} onSelect={() => chooseTheme(m)}>
              <span className={clsx(theme === m && "font-medium")}>{t(label)}</span>
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem icon={<LogOut className="h-3.5 w-3.5" />} onSelect={() => logout.mutate()}>
            {t("auth.signOut")}
          </MenuItem>
        </Menu>
      </div>
    </header>
  );
}

function NotificationBell() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const unread = useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: () => api.get<{ unread: number }>("notifications/unread/"),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const list = useQuery({
    queryKey: ["notifications", "recent"],
    queryFn: () => api.get<{ results: Notification[] }>("notifications/", { page_size: 12 }),
    enabled: open,
  });
  const markRead = useMutation({
    mutationFn: (body: { ids?: number[]; all?: boolean }) => api.post("notifications/", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const count = unread.data?.unread ?? 0;

  const openItem = (n: Notification) => {
    if (!n.is_read) markRead.mutate({ ids: [n.id] });
    setOpen(false);
    if (n.url) nav(n.url);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="relative grid h-8 w-8 place-items-center rounded text-muted hover:bg-subtle hover:text-fg" aria-label={`${t("nav.notifications")} (${count})`}>
          <Bell className="h-4 w-4" />
          {count > 0 && (
            <span className="absolute right-0.5 top-0.5 min-w-[16px] rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="z-50 w-[min(380px,calc(100vw-16px))] rounded-lg border border-line bg-surface shadow-pop">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-sm font-semibold">{t("nav.notifications")}</span>
            {count > 0 && (
              <button type="button" className="inline-flex items-center gap-1 text-xs text-accent hover:underline" onClick={() => markRead.mutate({ all: true })}>
                <CheckCheck className="h-3.5 w-3.5" />
                {t("common.markAllRead")}
              </button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {list.isLoading && <div className="p-4 text-center text-sm text-muted">{t("common.loading")}</div>}
            {list.data?.results.length === 0 && <div className="p-6 text-center text-sm text-muted">{t("notif.empty")}</div>}
            {list.data?.results.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => openItem(n)}
                className={clsx("flex w-full gap-2.5 border-b border-line px-3 py-2 text-left last:border-b-0 hover:bg-subtle", !n.is_read && "bg-accent/[0.04]")}
              >
                <Avatar user={n.actor} size={24} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm">{notificationText(n)}</span>
                  <span className="text-2xs text-muted">
                    {n.actor?.full_name ? `${n.actor.full_name} · ` : ""}
                    {relTime(n.created_at)}
                  </span>
                </span>
                {!n.is_read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />}
              </button>
            ))}
          </div>
          <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t border-line px-3 py-2 text-center text-xs font-medium text-accent hover:bg-subtle">
            {t("common.showAll")}
          </Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function PageFallback({ children }: { children: ReactNode }) {
  return <div className="py-10 text-center text-sm text-muted">{children}</div>;
}
