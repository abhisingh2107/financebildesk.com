import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Banknote, Bell, CircleUser, Flag, Gift, House, Inbox, LayoutDashboard, ListChecks, Menu,
  MessageSquare, ScrollText, Settings, Shield, Smartphone, Swords, Trophy, Users, Wallet, X,
  type LucideIcon,
} from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { RedirectToSignIn, UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { getMe, listNotifications, markNotificationsRead, type Me } from "@/lib/earn/api";
import { formatWhenTime } from "@/lib/earn/format";
import { StaffAlerts } from "./staff-alerts";
import { UserAlerts } from "./user-alerts";
import { UserPush } from "./user-push";
import { Button } from "./ui";

export type OpenDesk = Extract<Me, { blocked: null }>;
const DeskContext = createContext<OpenDesk | null>(null);

export function useDesk() {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error("Desk is only available inside the signed-in shell.");
  return desk;
}

const bottomNav: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Home", icon: House },
  { href: "/tournaments", label: "Tournaments", icon: Trophy },
  { href: "/history", label: "History", icon: ListChecks },
];

const menuNav: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Home", icon: House },
  { href: "/tournaments", label: "Tournaments", icon: Trophy },
  { href: "/rewards", label: "Rewards", icon: Gift },
  { href: "/work", label: "Work", icon: ListChecks },
  { href: "/wallet", label: "Wallet", icon: Wallet },
  { href: "/rules", label: "Rules", icon: ScrollText },
  { href: "/profile", label: "Profile", icon: CircleUser },
  { href: "/history", label: "History", icon: ListChecks },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/support", label: "Support", icon: Shield },
];

const adminNav: { href: string; label: string; icon: LucideIcon; perm?: string; ownerOnly?: boolean; anyPerm?: boolean }[] = [
  // Secondary admins always get a simple home if they have any permission
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, anyPerm: true },
  { href: "/admin/withdrawals", label: "Withdrawals", icon: Banknote, perm: "withdraw" },
  { href: "/admin/deposits", label: "Deposits", icon: Banknote, perm: "deposit" },
  { href: "/admin/bonuses", label: "Bonuses", icon: Wallet, perm: "bonus" },
  { href: "/admin/tournaments", label: "Tournaments", icon: Trophy, perm: "tournament" },
  { href: "/admin/tdm", label: "TDM matches", icon: Swords, perm: "tdm_matches" },
  { href: "/admin/reports", label: "Cheating & Reports", icon: Flag, perm: "cheating_reports" },
  { href: "/admin/support", label: "Support inbox", icon: MessageSquare, perm: "support_inbox" },
  { href: "/admin/transactions", label: "Transactions", icon: ScrollText, perm: "transactions" },
  { href: "/admin/tasks", label: "Work tasks", icon: ListChecks, perm: "work_tasks" },
  { href: "/admin/submissions", label: "Submissions", icon: Inbox, perm: "work_tasks" },
  { href: "/admin/alerts", label: "Notifications", icon: Bell, perm: "notifications" },
  // Owner-only controls (not grantable to secondary)
  { href: "/admin/users", label: "Users", icon: Users, ownerOnly: true },
  { href: "/admin/devices", label: "Same device", icon: Smartphone, ownerOnly: true },
  { href: "/admin/bgmi", label: "BGMI profiles", icon: Users, ownerOnly: true },
  { href: "/admin/warnings", label: "Warnings", icon: Flag, ownerOnly: true },
  { href: "/admin/rules", label: "Rules", icon: ScrollText, ownerOnly: true },
  { href: "/admin/settings", label: "Settings", icon: Settings, ownerOnly: true },
  { href: "/admin/admins", label: "Secondary Admins", icon: Shield, ownerOnly: true },
  { href: "/profile", label: "My Profile", icon: CircleUser, anyPerm: true },
];

function canAccessAdminItem(
  desk: { isOwner?: boolean; permissions?: Record<string, boolean> | null; role: string },
  item: { perm?: string; ownerOnly?: boolean; anyPerm?: boolean },
): boolean {
  if (desk.role !== "admin") return false;
  if (desk.isOwner) return true;
  if (item.ownerOnly) return false;
  const hasAny = Boolean(desk.permissions && Object.values(desk.permissions).some(Boolean));
  if (item.anyPerm) return hasAny;
  if (!item.perm) return true;
  return Boolean(desk.permissions && desk.permissions[item.perm] === true);
}

function filterAdminNav(desk: { isOwner?: boolean; permissions?: Record<string, boolean> | null; role: string }) {
  return adminNav.filter((item) => canAccessAdminItem(desk, item));
}

function isActive(path: string, href: string) {
  if (href === "/" || href === "/admin") return path === href;
  return path === href || path.startsWith(`${href}/`);
}

const pendingRefApply = new Set<string>();

export function BootScreen() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#0b1f3a] px-6 text-white">
      <div className="text-center">
        <p className="text-xs font-semibold tracking-[0.22em] text-yellow-300 uppercase">Auric</p>
        <h1 className="mt-3 font-display text-4xl leading-tight font-semibold">
          Play <span className="text-yellow-300">◆</span> Compete <span className="text-yellow-300">◆</span> Win
        </h1>
        <p className="mt-3 text-sm text-white/70">Play with Champ</p>
        <div className="mx-auto mt-5 h-1 w-16 animate-pulse rounded-full bg-yellow-400" />
      </div>
    </div>
  );
}

export function Shell({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const { user, isPending } = useCurrentUserState();
  const me = useQuery({
    queryKey: ["me", user?.id],
    enabled: mounted && Boolean(user),
    queryFn: () => getMe(),
    refetchInterval: 12000,
  });
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!user?.id) return;
    let cancel = false;
    void (async () => {
      try {
        const stampKey = `auric.device.sent.${user.id}`;
        const prev = Number(localStorage.getItem(stampKey) || "0");
        if (Date.now() - prev < 30 * 60 * 1000) return;
        const { collectDeviceSignal } = await import("@/lib/device/signal");
        const { recordMyDevice } = await import("@/lib/device/api");
        const signal = await collectDeviceSignal();
        if (cancel) return;
        await recordMyDevice({ data: signal });
        localStorage.setItem(stampKey, String(Date.now()));
      } catch {
        /* detection must never block the desk */
      }
    })();
    return () => {
      cancel = true;
    };
  }, [user?.id]);
  if (!mounted || isPending || (user && me.isLoading)) return <BootScreen />;
  if (!user) return <RedirectToSignIn />;
  if (me.isError) {
    return (
      <div className="grid min-h-screen place-items-center bg-paper px-6 text-center">
        <div>
          <p className="font-display text-2xl">Could not open your desk</p>
          <p className="mt-2 text-sm text-muted">{me.error instanceof Error ? me.error.message : "Try again."}</p>
        </div>
      </div>
    );
  }
  if (!me.data || me.data.blocked === "registration_closed") {
    return (
      <div className="grid min-h-screen place-items-center bg-paper px-6 text-center">
        <div className="max-w-md">
          <p className="font-display text-3xl">Registration is closed</p>
          <p className="mt-3 text-sm text-muted">An admin has paused new accounts.</p>
          <div className="mt-6 flex justify-center text-sm"><UserButton /></div>
        </div>
      </div>
    );
  }
  return (
    <DeskContext.Provider value={me.data}>
      <DeskFrame admin={admin}>{children}</DeskFrame>
    </DeskContext.Provider>
  );
}

function DeskFrame({ children, admin }: { children: ReactNode; admin: boolean }) {
  const desk = useDesk();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const name = desk.settings.siteName || "Auric";
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    let code = "";
    try {
      code = sessionStorage.getItem("auric_pending_ref")?.trim().toUpperCase() ?? "";
    } catch {
      return;
    }
    if (code.length < 4 || pendingRefApply.has(desk.userId)) return;
    pendingRefApply.add(desk.userId);
    void import("@/lib/play/api")
      .then(({ applyReferralCode }) => applyReferralCode({ data: { code } }))
      .then(async () => {
        try { sessionStorage.removeItem("auric_pending_ref"); } catch { /* ignore */ }
        const { toast } = await import("sonner");
        toast.success("Referral code applied");
      })
      .catch(async (error) => {
        const { errText } = await import("@/lib/earn/format");
        const msg = errText(error);
        if (/already applied|own code|not found|valid referral|registration is closed/i.test(msg)) {
          try { sessionStorage.removeItem("auric_pending_ref"); } catch { /* ignore */ }
        } else {
          pendingRefApply.delete(desk.userId);
        }
      });
  }, [desk.userId]);

  const isSecondary = Boolean(desk.isSecondaryAdmin) || (desk.role === "admin" && !desk.isOwner);
  const visibleAdminNav = filterAdminNav(desk);
  const staffOnly = isSecondary; // secondary admin: no player UI

  // Access to /admin/* requires admin role; secondary further needs matching perm
  let denied = admin && desk.role !== "admin";
  if (admin && desk.role === "admin" && !desk.isOwner) {
    // Find which nav item matches current path and check permission
    const match = adminNav.find((item) => isActive(path, item.href));
    if (match && !canAccessAdminItem(desk, match)) {
      denied = true;
    }
    // If no permissions at all, deny
    if (!desk.permissions || !Object.values(desk.permissions).some(Boolean)) {
      denied = true;
    }
  }

  // Secondary admins stay in admin area, but may open their own profile.
  // TDM match pages are also allowed when they have tdm_matches permission so they can review disputes, set rooms, decide winners, and refund.
  const hasTdmPerm = Boolean(desk.isOwner) || Boolean(desk.permissions && desk.permissions.tdm_matches === true);
  const allowedStaffPaths = ["/profile"];
  const onTdmStaffRoute = hasTdmPerm && (path === "/tdm" || path.startsWith("/tdm/"));
  const onPlayerRoute =
    !path.startsWith("/admin") &&
    !allowedStaffPaths.some((p) => path === p || path.startsWith(p + "/")) &&
    !onTdmStaffRoute;
  const blockPlayer = staffOnly && onPlayerRoute && !admin;

  return (
    <div className="min-h-screen bg-paper text-ink md:grid md:grid-cols-[15.5rem_1fr]">
      <aside className="hidden bg-sidebar text-paper md:flex md:flex-col md:justify-between md:px-4 md:py-6">
        <div>
          <Link to={staffOnly ? "/admin" : "/"} className="block px-2 font-display text-3xl tracking-tight">{name}</Link>
          <p className="mt-1 px-2 text-xs text-paper/60">
            {staffOnly ? "Secondary Admin desk" : "One wallet. Work and tournaments."}
          </p>
          {desk.isOwner ? (
            <p className="mt-2 px-2 text-[10px] font-semibold tracking-wide text-copper uppercase">Main Admin · Owner</p>
          ) : staffOnly ? (
            <p className="mt-2 px-2 text-[10px] font-semibold tracking-wide text-copper uppercase">Secondary Admin</p>
          ) : null}
          {!staffOnly ? <SideLinks items={menuNav} path={path} /> : null}
          {desk.role === "admin" ? (
            <>
              <p className="mt-6 px-3 text-xs tracking-[0.16em] text-paper/45 uppercase">Admin</p>
              <SideLinks items={visibleAdminNav} path={path} />
            </>
          ) : null}
        </div>
        <div className="px-2 text-sm text-paper/80"><UserButton /></div>
      </aside>
      <div className={staffOnly ? "pb-8" : "pb-24 md:pb-8"}>
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-2">
            <button type="button" className="grid h-11 w-11 place-items-center rounded-full border border-line md:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu className="size-5" />
            </button>
            <Link to={staffOnly ? "/admin" : "/"} className="font-display text-2xl md:hidden">{name}</Link>
            {staffOnly ? (
              <span className="rounded-full bg-copper/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-copper uppercase">
                Secondary Admin
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Notices />
            <Link to="/profile" className="hidden text-sm text-muted sm:block">{desk.name}</Link>
          </div>
        </header>
        {desk.settings.maintenanceMode ? <p className="bg-ink px-4 py-2 text-center text-sm text-paper">Maintenance is on. New submissions and withdrawals are paused.</p> : null}
        {desk.status === "suspended" ? <p className="bg-copper px-4 py-2 text-center text-sm text-paper">This account is suspended. You can look around, but you cannot submit work or withdraw.</p> : null}
        <main className="mx-auto max-w-5xl px-4 py-6 md:px-8">
          {denied || blockPlayer ? null : children}
        </main>
        {admin && desk.role === "admin" ? (
          <div className="mx-auto hidden max-w-5xl flex-wrap gap-2 px-4 pb-6 md:flex md:px-8">
            {visibleAdminNav.map((item) => (
              <Link
                key={item.href}
                to={item.href}
                className={`rounded-full border px-3 py-1.5 text-xs ${isActive(path, item.href) ? "border-copper bg-copper/10 text-copper" : "border-line text-muted"}`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        ) : null}
      </div>
      {!staffOnly ? (
        <nav className="nav-scroll fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-line bg-card md:hidden">
          {bottomNav.map((item) => {
            const Icon = item.icon;
            const on = isActive(path, item.href);
            return (
              <Link key={item.href} to={item.href} className={`flex min-h-16 flex-col items-center justify-center gap-1 px-2 text-xs ${on ? "text-copper" : "text-muted"}`}>
                <Icon className="size-5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      ) : (
        <nav className="nav-scroll fixed inset-x-0 bottom-0 z-30 flex gap-1 overflow-x-auto border-t border-line bg-card px-2 py-2 md:hidden">
          {visibleAdminNav.slice(0, 6).map((item) => {
            const Icon = item.icon;
            const on = isActive(path, item.href);
            return (
              <Link key={item.href} to={item.href} className={`flex min-w-[4.5rem] flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-[10px] ${on ? "bg-copper/10 text-copper" : "text-muted"}`}>
                <Icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
      {open ? (
        <div className="fixed inset-0 z-40 bg-ink/40 md:hidden" onClick={() => setOpen(false)}>
          <div className="flex h-full w-72 flex-col bg-sidebar p-5 text-paper" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="font-display text-3xl">{name}</p>
              <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="grid h-11 w-11 place-items-center"><X className="size-5" /></button>
            </div>
            {staffOnly ? (
              <p className="mt-2 px-2 text-xs font-semibold tracking-wide text-copper uppercase">Secondary Admin</p>
            ) : (
              <SideLinks items={menuNav} path={path} onNavigate={() => setOpen(false)} />
            )}
            {desk.role === "admin" ? (
              <>
                <p className="mt-6 px-3 text-xs tracking-[0.16em] text-paper/45 uppercase">Admin</p>
                <SideLinks items={visibleAdminNav} path={path} onNavigate={() => setOpen(false)} />
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {desk.role === "admin" ? <StaffAlerts /> : (
        <>
          <UserAlerts />
          <div className="fixed bottom-20 right-3 z-30"><UserPush /></div>
        </>
      )}
      {denied ? (
        <div className="fixed inset-0 z-10 grid place-items-center bg-paper/80 p-6 md:left-[15.5rem]">
          <div className="max-w-sm rounded-3xl border border-line bg-card p-6 text-center">
            <p className="font-display text-2xl">Access denied</p>
            <p className="mt-2 text-sm text-muted">
              {desk.role === "admin"
                ? "You do not have permission for this admin section. Contact the Main Admin (Owner)."
                : "Your account can take tasks and play. It cannot open the desk controls."}
            </p>
            <Link to={desk.role === "admin" ? "/admin" : "/"} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-ink px-4 text-sm text-paper">
              {desk.role === "admin" ? "Back to admin" : "Back to home"}
            </Link>
          </div>
        </div>
      ) : null}
      {blockPlayer ? (
        <div className="fixed inset-0 z-10 grid place-items-center bg-paper/80 p-6 md:left-[15.5rem]">
          <div className="max-w-sm rounded-3xl border border-line bg-card p-6 text-center">
            <p className="font-display text-2xl">Admin desk only</p>
            <p className="mt-2 text-sm text-muted">
              Secondary Admins cannot play games or use the player app. Open only the sections the Owner has permitted.
            </p>
            <Link to="/admin" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-ink px-4 text-sm text-paper">
              Go to Admin Dashboard
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SideLinks({
  items,
  path,
  onNavigate,
}: {
  items: { href: string; label: string; icon: LucideIcon }[];
  path: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="mt-4 space-y-1">
      {items.map((item) => {
        const Icon = item.icon;
        const on = isActive(path, item.href);
        return (
          <Link
            key={item.href}
            to={item.href}
            onClick={() => onNavigate?.()}
            className={`flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm ${on ? "bg-paper/10 text-paper" : "text-paper/70 hover:bg-paper/5"}`}
          >
            <Icon className="size-4" />
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

function Notices() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const notes = useQuery({ queryKey: ["notes", desk.userId], queryFn: () => listNotifications(), enabled: open });
  return (
    <div className="relative">
      <button
        type="button"
        className="relative grid h-11 w-11 place-items-center rounded-full border border-line bg-card"
        aria-label="Notifications"
        onClick={() => {
          setOpen((value) => !value);
          if (!open && desk.unread > 0) {
            void markNotificationsRead().then(() => queryClient.invalidateQueries({ queryKey: ["me"] }));
          }
        }}
      >
        <Bell className="size-4" />
        {desk.unread > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 grid min-h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white">
            {desk.unread > 99 ? "99+" : desk.unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-80 max-w-[80vw] rounded-3xl border border-line bg-card p-3 shadow-sm">
          <p className="px-2 py-1 text-sm font-medium">Notices</p>
          {notes.isLoading ? <p className="px-2 py-4 text-sm text-muted">Loading…</p> : null}
          {notes.data?.length === 0 ? <p className="px-2 py-4 text-sm text-muted">Nothing new.</p> : null}
          <div className="max-h-80 space-y-2 overflow-auto">
            {notes.data?.map((note) => (
              <div key={note.id} className="rounded-2xl bg-paper px-3 py-2">
                <p className="text-sm font-medium">{note.title}</p>
                <p className="text-xs leading-relaxed text-muted">{note.body}</p>
                <p className="mt-1 text-xs text-muted">{formatWhenTime(note.createdAt)}</p>
              </div>
            ))}
          </div>
          <Link
            to="/notifications"
            className="mt-2 block w-full rounded-full py-2 text-center text-sm font-medium text-copper hover:underline"
            onClick={() => setOpen(false)}
          >
            View all notifications
          </Link>
          <Button variant="ghost" className="mt-1 w-full" onClick={() => setOpen(false)}>Close</Button>
        </div>
      ) : null}
    </div>
  );
}
