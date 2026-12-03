// Which parts of the chat's top bar a host shows. The host decides: a chat
// embedded with its agent already chosen may want no bar at all, or only the
// model and metrics, and the user cannot turn back on what the host turned off.

/** The top bar's layout, set by the host. Every control defaults to shown. */
export interface ChatHeaderOptions {
  /** The agent picker. */
  agent?: boolean;
  /** The model & thinking settings: the Config button and its panel. */
  config?: boolean;
  /** The provider/model actually serving the run. */
  model?: boolean;
  /** Token counts, tokens per second and the context gauge. */
  metrics?: boolean;
  /** The Compact button. */
  compact?: boolean;
  /** Let the user collapse the bar to a thin strip and expand it again. */
  collapsible?: boolean;
  /** Start collapsed (with `collapsible`). Read when the chat mounts. */
  defaultCollapsed?: boolean;
}

export type ResolvedHeader = Required<ChatHeaderOptions>;

/** The bar to render, or null for none: `false`, or every control turned off
 *  (a bar with nothing in it, even a collapsible one, is only a stray line). */
export function resolveHeader(header: ChatHeaderOptions | false | undefined): ResolvedHeader | null {
  if (header === false) return null;
  const h = header ?? {};
  const resolved: ResolvedHeader = {
    agent: h.agent ?? true,
    config: h.config ?? true,
    model: h.model ?? true,
    metrics: h.metrics ?? true,
    compact: h.compact ?? true,
    collapsible: h.collapsible ?? false,
    defaultCollapsed: false,
  };
  resolved.defaultCollapsed = resolved.collapsible && (h.defaultCollapsed ?? false);
  const anyControl = resolved.agent || resolved.config || resolved.model || resolved.metrics || resolved.compact;
  return anyControl ? resolved : null;
}
