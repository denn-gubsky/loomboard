import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  AppWindow,
  Brain,
  FolderTree,
  LayoutGrid,
  Library as LibraryIcon,
  Lightbulb,
  LightbulbOff,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelsTopLeft,
  Sun,
  Share2,
  ShieldCheck,
  UserCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useConnection } from "../state/connection";
import { accessSummary, tokenKindLabel, type GatedView } from "../lib/capabilities";
import { useTheme } from "../hooks/useTheme";
import { setSuggestions, useSuggestions } from "../state/suggestions";
import { LOCALE_NAMES, useAppI18n } from "../i18n";
import { APP_LOCALES, type AppLocale } from "../state/locale";
import { NAV_HEIGHT_STEP, clampNavHeight, loadNavHeight, saveNavHeight } from "../lib/sidebarSplit";
import NewChatButton from "./NewChatButton";
import ConversationList from "./ConversationList";
// The wordmark ships in two fills (dark UI wants the white one, light the black);
// the square mark stands in when the rail is collapsed to icon width.
import logoWhite from "../assets/loomboard-logo-white.svg";
import logoBlack from "../assets/loomboard-logo-black.svg";
import brandMark from "../assets/loomboard-favicon.svg";

/** Chats, Pages and My access are open to everyone; the rest are gated. */
export type SidebarView = "chat" | "access" | "surfaces" | GatedView;

interface Props {
  view: SidebarView;
  onViewChange: (view: SidebarView) => void;
}

// Labels and titles come from the pack, keyed by view.
const GATED: { view: GatedView; Icon: LucideIcon }[] = [
  { view: "library", Icon: LibraryIcon },
  { view: "documents", Icon: FolderTree },
  { view: "memory", Icon: Brain },
  { view: "boards", Icon: LayoutGrid },
  { view: "workflow", Icon: Workflow },
  { view: "canvas", Icon: Share2 },
  { view: "users", Icon: UserCheck },
  { view: "apps", Icon: AppWindow },
];

const COLLAPSE_KEY = "loomboard.sidebarCollapsed";

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function Sidebar({ view, onViewChange }: Props) {
  const { principal, capabilities, disconnect, signIn } = useConnection();
  const { theme, toggle } = useTheme();
  const suggestions = useSuggestions();
  const { t, locale, setLocale } = useAppI18n();
  // Read synchronously on first render so there's no expand→collapse flash.
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  // Log out is one click away from wiping the stored bearer, and the only way
  // back is re-pasting a token the user may not have to hand — so it confirms.
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  // Escape closes the confirmation. Bound to the document, not the card: clicking
  // the card's text moves focus off the buttons, and a handler on the card only
  // sees keys from inside it.
  useEffect(() => {
    if (!confirmingLogout) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmingLogout(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmingLogout]);

  // The menu's height above the chat list, set with the splitter between them.
  // Null: the whole menu. Only the Chats view applies it; the other views have
  // no list below the menu to make room for.
  const [navHeight, setNavHeight] = useState(loadNavHeight);
  const navRef = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; height: number } | null>(null);

  function resizeNav(height: number) {
    const nav = navRef.current;
    if (!nav) return;
    const next = clampNavHeight(height, nav.scrollHeight);
    setNavHeight(next);
    saveNavHeight(next);
  }
  function onSplitDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !navRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, height: navRef.current.getBoundingClientRect().height };
  }
  function onSplitMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current) resizeNav(drag.current.height + e.clientY - drag.current.y);
  }
  function onSplitKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const nav = navRef.current;
    if (!nav) return;
    const height = nav.getBoundingClientRect().height;
    if (e.key === "ArrowUp") resizeNav(height - NAV_HEIGHT_STEP);
    else if (e.key === "ArrowDown") resizeNav(height + NAV_HEIGHT_STEP);
    else if (e.key === "Home") resizeNav(0);
    else if (e.key === "End") resizeNav(nav.scrollHeight);
    else return;
    e.preventDefault();
  }
  const split = view === "chat" && navHeight !== null;

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // storage unavailable — collapse just won't persist.
      }
      return next;
    });
  }

  return (
    <aside className={collapsed ? "sidebar collapsed" : "sidebar"}>
      <div className="sidebar-head">
        {collapsed ? (
          <img className="brand-mark" src={brandMark} alt="loomboard" />
        ) : (
          <img
            className="brand-logo"
            src={theme === "dark" ? logoWhite : logoBlack}
            alt="loomboard"
          />
        )}
        <button
          className="btn-ghost sm collapse-btn"
          onClick={toggleCollapsed}
          title={collapsed ? t.sidebar.expand : t.sidebar.collapse}
          aria-label={collapsed ? t.sidebar.expand : t.sidebar.collapse}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <nav
        ref={navRef}
        className={split ? "side-nav split" : "side-nav"}
        style={split ? { height: navHeight } : undefined}
      >
        <button
          className={view === "chat" ? "side-nav-btn active" : "side-nav-btn"}
          onClick={() => onViewChange("chat")}
          title={t.nav.chat.title}
        >
          <MessageSquare size={16} /> <span className="label">{t.nav.chat.label}</span>
        </button>
        {/* Only the views loomcycle says this principal can reach: the rest
            would only get 403s. */}
        {GATED.filter((g) => capabilities.views[g.view]).map(({ view: v, Icon }) => {
          const { label, title } = t.nav[v];
          return (
            <button
              key={v}
              className={view === v ? "side-nav-btn active" : "side-nav-btn"}
              onClick={() => onViewChange(v)}
              title={title}
            >
              <Icon size={16} /> <span className="label">{label}</span>
            </button>
          );
        })}
        {/* Pages shared with this user, and their kept pages (RFC IH): every
            principal may have some. */}
        <button
          className={view === "surfaces" ? "side-nav-btn active" : "side-nav-btn"}
          onClick={() => onViewChange("surfaces")}
          title={t.nav.surfaces.title}
        >
          <PanelsTopLeft size={16} /> <span className="label">{t.nav.surfaces.label}</span>
        </button>
        <button
          className={view === "access" ? "side-nav-btn active" : "side-nav-btn"}
          onClick={() => onViewChange("access")}
          title={t.nav.access.title}
        >
          <ShieldCheck size={16} /> <span className="label">{t.nav.access.label}</span>
        </button>
      </nav>

      {view === "chat" ? (
        <>
          <div
            className="side-split"
            role="separator"
            aria-orientation="horizontal"
            aria-label={t.sidebar.resizeMenu}
            title={t.sidebar.resizeMenuTitle}
            tabIndex={0}
            onPointerDown={onSplitDown}
            onPointerMove={onSplitMove}
            onPointerUp={() => (drag.current = null)}
            onLostPointerCapture={() => (drag.current = null)}
            onDoubleClick={() => {
              setNavHeight(null);
              saveNavHeight(null);
            }}
            onKeyDown={onSplitKey}
          />
          <NewChatButton />
          <ConversationList collapsed={collapsed} />
        </>
      ) : (
        <div className="side-fill" />
      )}

      <div className="sidebar-foot">
        {!collapsed && (
          <div className="who" title={accessSummary(principal, signIn !== null, t)}>
            <strong>
              {principal?.subject ?? "—"}
              {tokenKindLabel(principal, t) && (
                <span className="who-kind">{tokenKindLabel(principal, t)}</span>
              )}
            </strong>
            <span>{principal?.tenant_id}</span>
          </div>
        )}
        <label className="lang-select" title={t.sidebar.language}>
          <span aria-hidden>{locale.toUpperCase()}</span>
          <select
            value={locale}
            onChange={(e) => setLocale(e.target.value as AppLocale)}
            aria-label={t.sidebar.language}
          >
            {APP_LOCALES.map((l) => (
              <option key={l} value={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
        <button
          className="btn-ghost sm"
          onClick={() => setSuggestions(!suggestions)}
          title={suggestions ? t.sidebar.suggestionsOn : t.sidebar.suggestionsOff}
          aria-label={t.sidebar.suggestions}
          aria-pressed={suggestions}
        >
          {suggestions ? <Lightbulb size={15} /> : <LightbulbOff size={15} />}
        </button>
        <button
          className="btn-ghost sm"
          onClick={toggle}
          title={theme === "dark" ? t.sidebar.toLight : t.sidebar.toDark}
          aria-label={t.sidebar.toggleTheme}
        >
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <button
          className="btn-ghost sm"
          onClick={() => setConfirmingLogout(true)}
          title={t.sidebar.logOut}
          aria-label={t.sidebar.logOut}
          aria-expanded={confirmingLogout}
        >
          <LogOut size={15} />
        </button>

        {confirmingLogout && (
          <div className="logout-confirm" role="dialog" aria-label={t.sidebar.confirmLogOut}>
            <p className="logout-confirm-title">{t.sidebar.logOutQuestion}</p>
            <p className="logout-confirm-note">
              {signIn ? t.sidebar.logOutSignIn : t.sidebar.logOutToken}
            </p>
            <div className="logout-confirm-actions">
              {/* Cancel takes focus: on a destructive prompt, a stray Enter should
                  back out, not commit. */}
              <button
                type="button"
                className="btn-ghost sm"
                autoFocus
                onClick={() => setConfirmingLogout(false)}
              >
                {t.common.cancel}
              </button>
              <button type="button" className="logout-confirm-go" onClick={disconnect}>
                {t.sidebar.logOut}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
