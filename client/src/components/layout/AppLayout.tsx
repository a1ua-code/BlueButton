// The frame around every page: top bar on desktop, bottom tab bar on phones (SRS IR-01, IR-02).
// To add a page to the navigation, add it to NAV_ITEMS.
import { useQuery } from "@tanstack/react-query";
import { NavLink, Outlet, useNavigate } from "react-router";
import { resendVerification } from "../../api/auth";
import { errorMessage } from "../../api/client";
import { fetchPublicSettings } from "../../api/users";
import { useAuth } from "../../auth/AuthContext";
import { useUnreadCounts } from "../chat/ChatNotifier";
import { NotificationBell } from "../notifications/NotificationBell";
import { setTimeZone } from "../../lib/format";
import { Button, ButtonLink, useToast } from "../ui";

// `player: true` items are hidden for admin accounts (moderation only, they can't play).
const NAV_ITEMS = [
  { to: "/", label: "Parties", icon: "🎲", end: true },
  { to: "/create", label: "Create", icon: "➕", player: true },
  { to: "/my-parties", label: "My Parties", icon: "📅", player: true },
  { to: "/bookmarks", label: "Bookmarks", icon: "🔖", player: true },
  { to: "/chats", label: "Chats", icon: "💬", player: true },
  { to: "/cafes", label: "Cafes", icon: "📍" },
];
const ADMIN_ITEM = { to: "/admin", label: "Admin", icon: "🛡️", end: false };

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-full px-3 py-2 text-sm font-semibold transition-colors ${
    isActive
      ? "bg-brand-100 text-brand-800"
      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
  }`;

export function AppLayout() {
  const { user, logout } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const navItems = isAdmin
    ? [...NAV_ITEMS.filter((i) => !("player" in i && i.player)), ADMIN_ITEM]
    : NAV_ITEMS;
  const { total } = useUnreadCounts();
  const chatBadge =
    total > 0 && user ? (
      <span
        className="ml-1 rounded-full bg-brand-700 px-1.5 py-0.5 text-[10px] font-bold text-white"
        aria-label={`${total} unread messages`}
      >
        {total > 99 ? "99+" : total}
      </span>
    ) : null;
  const navigate = useNavigate();
  const toast = useToast();
  // Admin-controlled settings (FR-16): display time zone and an optional announcement banner.
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: fetchPublicSettings,
    staleTime: 5 * 60_000,
  });
  if (settings.data) setTimeZone(settings.data.timeZone);

  async function handleLogout() {
    await logout();
    toast.info("Logged out");
    navigate("/");
  }

  return (
    <div className="min-h-screen pb-24 lg:pb-0">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header className="clubhouse-header sticky top-0 z-40 border-b border-brand-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-20 max-w-7xl flex-wrap py-3 items-center gap-4 px-4">
          <NavLink
            to="/"
            className="flex items-center gap-2 font-extrabold tracking-tight text-brand-800"
          >
            <span className="brand-mark" aria-hidden="true">
              ⚄
            </span>
            <span className="text-xl">
              BlueButton
              <span className="block text-[10px] tracking-[.2em] text-brand-700">
                THE BOARD-GAME CLUBHOUSE
              </span>
            </span>
          </NavLink>

          <nav className="hidden flex-1 justify-center gap-1 lg:flex" aria-label="Main">
            {navItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
                {item.label}
                {item.to === "/chats" && chatBadge}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {user ? (
              <>
                <NotificationBell />
                <NavLink
                  to="/profile"
                  className="text-sm font-medium text-slate-700 hover:text-brand-700"
                >
                  {user.nickname}
                </NavLink>
                <Button variant="ghost" size="sm" onClick={handleLogout}>
                  Log out
                </Button>
              </>
            ) : (
              <>
                <ButtonLink to="/login" variant="ghost" size="sm">
                  Log in
                </ButtonLink>
                <ButtonLink to="/register" size="sm">
                  Sign up
                </ButtonLink>
              </>
            )}
          </div>
        </div>
      </header>

      {settings.data?.announcement && (
        <div role="status" className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          <span aria-hidden="true">📢 </span>
          {settings.data.announcement}
        </div>
      )}

      {user && !user.emailVerified && user.role !== "ADMIN" && (
        <div role="status" className="bg-sky-50 px-4 py-2 text-center text-sm text-sky-900">
          <span aria-hidden="true">✉️ </span>
          Please verify your email ({user.email}) to create, join or bookmark parties.{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={async () => {
              try {
                const r = await resendVerification();
                (r.sent ? toast.success : toast.info)(r.message);
              } catch (err) {
                toast.error(errorMessage(err));
              }
            }}
          >
            Resend email
          </button>
        </div>
      )}

      <main id="main-content" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>

      <footer className="mx-auto hidden max-w-7xl border-t border-brand-200 px-6 py-8 text-sm text-slate-500 lg:block">
        Good games bring people together. BlueButton · KAIST CS350 ·{" "}
        <NavLink to="/help" className="underline">
          Help &amp; FAQ
        </NavLink>
      </footer>

      {/* Bottom tab bar on phones */}
      <nav
        className={`fixed inset-x-0 bottom-0 z-40 grid ${isAdmin ? "grid-cols-3" : "grid-cols-6"} border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden`}
        aria-label="Main"
      >
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-2 text-xs ${isActive ? "text-brand-700" : "text-slate-500"}`
            }
          >
            <span aria-hidden="true" className="text-lg leading-none">
              {item.icon}
            </span>
            <span>
              {item.label}
              {item.to === "/chats" && chatBadge}
            </span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
