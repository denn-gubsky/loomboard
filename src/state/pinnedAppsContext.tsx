import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { foldTranscript, type SurfaceHost } from "../chat";
import { surfacesOf } from "../chat/lib/eventReducer";
import { buildConnection } from "../lib/buildConnection";
import { getClient } from "../lib/loomcycle";
import { usePinLeases, usePinnedApps, useReconcilePins, type PinnedApps } from "../hooks/usePinnedApps";
import { useConnection } from "./connection";
import { useConversations } from "./conversations";
import {
  checkPinsByExposures,
  checkPinsByTranscripts,
  exposureReaderOf,
  pinsKey,
  type PinnedApp,
} from "./pinnedApps";

export interface PinnedAppsValue extends PinnedApps {
  /** How the app panel shows a pinned page; null before a connection. */
  host: SurfaceHost | null;
}

const PinnedAppsContext = createContext<PinnedAppsValue | null>(null);

/** The pages pinned to the app panel, for every view of the app shell. They
 *  live above the chat so a pinned page keeps its lease while the user is in
 *  another view (Documents, the canvas): it stays open as long as it is
 *  pinned. */
export function PinnedAppsProvider({ children }: { children: ReactNode }) {
  const { settings, principal, signIn } = useConnection();
  const { conversations } = useConversations();
  const key = pinsKey(settings?.baseUrl ?? "", principal);
  const pinned = usePinnedApps(key);
  const client = settings ? getClient(settings, signIn) : null;
  const host = useMemo<SurfaceHost | null>(() => {
    if (!settings || !client) return null;
    const conn = buildConnection(settings, signIn);
    return { client, frameBase: conn.frameBaseUrl ?? conn.baseUrl, onClosed: pinned.apply };
  }, [settings, signIn, client, pinned.apply]);

  usePinLeases(client, pinned.pins, pinned.apply);

  const sessionOf = useCallback(
    (conversationId: string) => conversations.find((c) => c.id === conversationId)?.sessionId,
    [conversations],
  );
  useReconcilePins(
    key,
    pinned.pins,
    pinned.apply,
    useCallback(
      async (live: readonly PinnedApp[]) => {
        if (!client) return [];
        const reader = exposureReaderOf(client);
        if (reader) {
          try {
            return await checkPinsByExposures(reader, live);
          } catch {
            // A server before 1.174.0 cannot list pages: read the chats instead.
          }
        }
        return checkPinsByTranscripts(live, async (conversationId) => {
          const sessionId = sessionOf(conversationId);
          return sessionId ? surfacesOf(foldTranscript(await client.getTranscript(sessionId))) : null;
        });
      },
      [client, sessionOf],
    ),
  );

  const { pins, pin, unpin, apply } = pinned;
  const value = useMemo<PinnedAppsValue>(() => ({ pins, pin, unpin, apply, host }), [pins, pin, unpin, apply, host]);
  return <PinnedAppsContext.Provider value={value}>{children}</PinnedAppsContext.Provider>;
}

export function usePinnedAppsContext(): PinnedAppsValue {
  const v = useContext(PinnedAppsContext);
  if (!v) throw new Error("usePinnedAppsContext outside PinnedAppsProvider");
  return v;
}
