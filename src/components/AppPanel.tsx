import { useEffect, useState } from "react";
import { AppWindow, ChevronRight, Pin, PinOff } from "lucide-react";
import { canFrame, ChatLocaleProvider, SurfaceFrame, type SurfaceHost, type SurfaceItem } from "../chat";
import { describeSurfaceClosed } from "../chat/lib/surface";
import { describePinDeadline, type PinnedApp } from "../state/pinnedApps";
import { displayTitle } from "../lib/chatIndex";
import { useAppI18n } from "../i18n";

// The app panel beside the chat (workspace apps plan, P2/P3): the pages the
// user pinned, one tab each, across every chat. Every live page keeps its
// frame mounted, hidden when its tab is not open and while the panel is
// folded to its rail, so an app keeps its state while the user looks away.

export default function AppPanel({
  pins,
  host,
  onClosed,
  width,
  collapsed,
  onCollapsedChange,
  chatTitle,
  currentChatId,
  onOpenChat,
  onUnpin,
}: {
  pins: readonly PinnedApp[];
  /** How a page is shown; null (or a client before frames) names it only. */
  host: SurfaceHost | null;
  /** A frame found its page closed. */
  onClosed: (surface: SurfaceItem) => void;
  width: number;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  /** The title of a pin's chat, or undefined when this browser no longer has it. */
  chatTitle: (conversationId: string) => string | undefined;
  /** The chat on screen beside the panel: no "Open the chat" for it. */
  currentChatId?: string;
  onOpenChat: (conversationId: string) => void;
  onUnpin: (exposureId: string) => void;
}) {
  const { t, chatT, locale } = useAppI18n();
  const [activeId, setActiveId] = useState<string>();
  const active = pins.find((p) => p.exposureId === activeId) ?? pins[0];
  // FluidUI pages that changed while their tab was not on screen (RFC HM §7
  // `attention`), cleared when the tab is opened.
  const [changed, setChanged] = useState<ReadonlySet<string>>(() => new Set());
  const openTab = (id: string) => {
    setActiveId(id);
    setChanged((s) => {
      if (!s.has(id)) return s;
      const next = new Set(s);
      next.delete(id);
      return next;
    });
  };
  // The deadline line reads the clock; refresh it now and then.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const framing = canFrame(host);

  return (
    <>
      {collapsed && (
        <button
          type="button"
          className="app-panel-rail"
          onClick={() => onCollapsedChange(false)}
          title={t.apps.showPanel}
          aria-label={t.apps.showPanelCount(pins.length)}
        >
          <Pin size={15} aria-hidden />
          <span className="app-panel-rail__count">{pins.length}</span>
        </button>
      )}
      {/* The pages' frames are the chat's, outside any <Chat>: they take the language here. */}
      <ChatLocaleProvider locale={locale}>
        <aside className="app-panel" style={{ width }} aria-label={t.apps.panel} hidden={collapsed}>
          <header className="app-panel__bar">
            <span className="app-panel__heading">{t.apps.pinned}</span>
            <button
              type="button"
              className="app-panel__icon"
              aria-label={t.apps.hidePanel}
              onClick={() => onCollapsedChange(true)}
            >
              <ChevronRight size={16} />
            </button>
          </header>
          <div className="app-panel__tabs" role="tablist" aria-label={t.apps.pinned}>
            {pins.map((p) => {
              const title = p.title || chatT.surface.untitled;
              const marked = changed.has(p.exposureId);
              return (
                <button
                  key={p.exposureId}
                  type="button"
                  role="tab"
                  aria-selected={p === active}
                  className={`app-panel__tab ${p.state}${marked ? " attention" : ""}`}
                  onClick={() => openTab(p.exposureId)}
                  title={marked ? t.apps.changedWhileAway(title) : title}
                >
                  <span className="app-panel__dot" aria-hidden />
                  <span className="app-panel__tab-title">{title}</span>
                </button>
              );
            })}
          </div>
          {pins.map((p) => (
            <PinnedAppView
              key={p.exposureId}
              pin={p}
              shown={p === active}
              now={now}
              host={framing ? host : null}
              onClosed={(reason) =>
                onClosed({ exposureId: p.exposureId, kind: p.kind, state: "closed", ...(reason && { closedReason: reason }) })
              }
              chatTitle={chatTitle(p.conversationId)}
              onOpenChat={p.conversationId === currentChatId ? undefined : () => onOpenChat(p.conversationId)}
              onUnpin={() => onUnpin(p.exposureId)}
              onAttention={() => {
                // Seen already: the tab is open and the panel unfolded.
                if (p === active && !collapsed) return;
                setChanged((s) => (s.has(p.exposureId) ? s : new Set(s).add(p.exposureId)));
              }}
            />
          ))}
        </aside>
      </ChatLocaleProvider>
    </>
  );
}

function PinnedAppView({
  pin,
  shown,
  now,
  host,
  onClosed,
  chatTitle,
  onOpenChat,
  onUnpin,
  onAttention,
}: {
  pin: PinnedApp;
  shown: boolean;
  now: number;
  /** Set when pages can be shown in a frame. */
  host: SurfaceHost | null;
  onClosed: (reason: string | undefined) => void;
  chatTitle: string | undefined;
  /** Absent when the chat is the one on screen. */
  onOpenChat?: () => void;
  onUnpin: () => void;
  /** A FluidUI page changed while it may not have been seen. */
  onAttention: () => void;
}) {
  const { t, chatT, locale } = useAppI18n();
  const live = pin.state === "live";
  const framed = live && !!host;
  const deadline = describePinDeadline(pin, now, t, locale);
  return (
    <div className={`app-panel__body${framed ? " framed" : ""}`} role="tabpanel" hidden={!shown}>
      <div className="app-panel__title">
        <AppWindow size={16} aria-hidden />
        <span>{pin.title || chatT.surface.untitled}</span>
        <span className={`app-panel__state ${pin.state}`}>{live ? chatT.surface.live : chatT.surface.closedBadge}</span>
      </div>
      <p className="app-panel__by">
        {chatT.surface.pageBy(pin.agent)}
        {chatTitle !== undefined && <> · {t.apps.inChat(displayTitle(chatTitle, t))}</>}
      </p>
      {framed ? null : live ? (
        <>
          <p className="app-panel__note">{chatT.surface.cannotShowHere}</p>
          {deadline && <p className="app-panel__note">{deadline}</p>}
        </>
      ) : (
        <p className="app-panel__note">
          {describeSurfaceClosed(pin.closedReason, chatT)} {t.apps.bringBack}
        </p>
      )}
      <div className="app-panel__actions">
        {chatTitle !== undefined && onOpenChat && (
          <button type="button" onClick={onOpenChat}>
            {t.apps.openChat}
          </button>
        )}
        <button type="button" onClick={onUnpin}>
          <PinOff size={14} aria-hidden /> {chatT.surface.unpin}
        </button>
      </div>
      {framed && (
        <SurfaceFrame
          host={host}
          exposureId={pin.exposureId}
          title={pin.title}
          agent={pin.agent}
          fill
          onClosed={onClosed}
          fluid={pin.fluid}
          onAttention={onAttention}
          paused={pin.paused}
        />
      )}
    </div>
  );
}
