import { useEffect, useState } from "react";
import { AppWindow, ChevronRight, Pin, PinOff } from "lucide-react";
import { describeSurfaceClosed } from "../chat/lib/surface";
import { describePinDeadline, type PinnedApp } from "../state/pinnedApps";

// The app panel beside the chat (workspace apps plan, P3): the pages the user
// pinned, one tab each, across every chat. Until loomcycle can open a page in
// a frame (RFC HI) a tab names its page and its state; the frame takes the
// body's place in P2.

export default function AppPanel({
  pins,
  width,
  collapsed,
  onCollapsedChange,
  chatTitle,
  currentChatId,
  onOpenChat,
  onUnpin,
}: {
  pins: readonly PinnedApp[];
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
  const [activeId, setActiveId] = useState<string>();
  const active = pins.find((p) => p.exposureId === activeId) ?? pins[0];
  // The deadline line reads the clock; refresh it now and then.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  if (collapsed) {
    return (
      <button
        type="button"
        className="app-panel-rail"
        onClick={() => onCollapsedChange(false)}
        title="Show the app panel"
        aria-label={`Show the app panel (${pins.length} pinned)`}
      >
        <Pin size={15} aria-hidden />
        <span className="app-panel-rail__count">{pins.length}</span>
      </button>
    );
  }
  return (
    <aside className="app-panel" style={{ width }} aria-label="App panel">
      <header className="app-panel__bar">
        <span className="app-panel__heading">Pinned apps</span>
        <button
          type="button"
          className="app-panel__icon"
          aria-label="Hide the app panel"
          onClick={() => onCollapsedChange(true)}
        >
          <ChevronRight size={16} />
        </button>
      </header>
      <div className="app-panel__tabs" role="tablist" aria-label="Pinned apps">
        {pins.map((p) => (
          <button
            key={p.exposureId}
            type="button"
            role="tab"
            aria-selected={p === active}
            className={`app-panel__tab ${p.state}`}
            onClick={() => setActiveId(p.exposureId)}
            title={p.title || "Untitled page"}
          >
            <span className="app-panel__dot" aria-hidden />
            <span className="app-panel__tab-title">{p.title || "Untitled page"}</span>
          </button>
        ))}
      </div>
      {active && (
        <PinnedAppView
          key={active.exposureId}
          pin={active}
          now={now}
          chatTitle={chatTitle(active.conversationId)}
          onOpenChat={active.conversationId === currentChatId ? undefined : () => onOpenChat(active.conversationId)}
          onUnpin={() => onUnpin(active.exposureId)}
        />
      )}
    </aside>
  );
}

function PinnedAppView({
  pin,
  now,
  chatTitle,
  onOpenChat,
  onUnpin,
}: {
  pin: PinnedApp;
  now: number;
  chatTitle: string | undefined;
  /** Absent when the chat is the one on screen. */
  onOpenChat?: () => void;
  onUnpin: () => void;
}) {
  const live = pin.state === "live";
  const deadline = describePinDeadline(pin, now);
  return (
    <div className="app-panel__body" role="tabpanel">
      <div className="app-panel__title">
        <AppWindow size={16} aria-hidden />
        <span>{pin.title || "Untitled page"}</span>
        <span className={`app-panel__state ${pin.state}`}>{live ? "Live" : "Closed"}</span>
      </div>
      <p className="app-panel__by">
        {pin.agent ? `Interactive page by ${pin.agent}` : "Interactive page by the agent"}
        {chatTitle !== undefined && <> · in “{chatTitle}”</>}
      </p>
      {live ? (
        <>
          <p className="app-panel__note">
            It is running, but loomboard cannot show it here yet: that needs a newer loomcycle.
          </p>
          {deadline && <p className="app-panel__note">{deadline}</p>}
        </>
      ) : (
        <p className="app-panel__note">
          {describeSurfaceClosed(pin.closedReason)} Open its chat to ask the agent to bring it back.
        </p>
      )}
      <div className="app-panel__actions">
        {chatTitle !== undefined && onOpenChat && (
          <button type="button" onClick={onOpenChat}>
            Open the chat
          </button>
        )}
        <button type="button" onClick={onUnpin}>
          <PinOff size={14} aria-hidden /> Unpin
        </button>
      </div>
    </div>
  );
}
