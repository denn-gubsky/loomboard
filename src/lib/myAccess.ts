import type { AuthzAppliedBinding, AuthzDecision, AuthzEvaluationRequest, WhoamiResponse } from "@loomcycle/client";
import { en, type AppMessages } from "../i18n/en";

// The "My access" view's logic, kept pure: what /v1/_me says about how the
// principal is connected, and how to ask and read a "may I…?" question about
// itself (POST /v1/_authz/explain, open to any principal about its own
// subject). The wording follows loomcycle's access simulator
// (web/src/components/access/SimulatorTab.tsx), so the two read alike.

/** One labelled fact about the connection. */
export interface Fact {
  label: string;
  value: string;
}

/** How the principal is connected, one fact per thing /v1/_me told us. A
 *  field the server did not send is left out rather than shown as "—". */
export function connectionFacts(p: WhoamiResponse, signedIn: boolean, t: AppMessages = en, locale?: string): Fact[] {
  const m = t.myAccess;
  const when = (iso: string): string => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale ? [locale] : []);
  };
  const out: Fact[] = [
    { label: m.subject, value: p.subject || "—" },
    { label: m.tenant, value: p.tenant_id || "default" },
    { label: m.connectedWith, value: signedIn ? m.viaSignIn : p.open_mode ? m.viaOpenMode : m.viaToken },
  ];
  const a = p.auth;
  if (a?.gate) out.push({ label: m.signInOption, value: a.gate });
  if (a?.amr?.length) out.push({ label: m.methods, value: a.amr.join(", ") });
  if (a?.auth_time) out.push({ label: m.signedIn, value: when(a.auth_time) });
  if (a?.session_expires_at) {
    out.push({ label: m.sessionEnds, value: m.sessionEndsAt(when(a.session_expires_at)) });
  }
  if (a?.status === "pending") out.push({ label: m.status, value: m.awaitingApproval });
  const r = p.restrictions;
  if (r?.agents?.length) out.push({ label: m.limitedToAgents, value: r.agents.join(", ") });
  if (r?.overrides) {
    out.push({ label: m.mayChange, value: r.overrides === "none" ? m.none : r.overrides.join(", ") });
  }
  if (r?.rate) {
    out.push({ label: m.runStarts, value: m.rate(r.rate.per_minute, r.rate.burst || undefined) });
  }
  if (r?.retention === "none") out.push({ label: m.runHistory, value: m.historyNotKept });
  return out;
}

/** What the access-rule mode means for this principal, in a sentence. */
export function modeNote(mode: string | undefined, t: AppMessages = en): string {
  switch (mode) {
    case "enforce":
      return t.myAccess.modeEnforce;
    case "shadow":
      return t.myAccess.modeShadow;
    case "compat":
      return t.myAccess.modeCompat;
    default:
      return t.myAccess.modeNone;
  }
}

/** The question for "may I ‹action› ‹type›:‹name›?" about the caller. A blank
 *  name asks about any instance of the type. Null until an action and a type
 *  are given. */
export function selfQuestion(action: string, type: string, name: string): AuthzEvaluationRequest | null {
  const a = action.trim();
  const t = type.trim();
  if (!a || !t) return null;
  return { action: { name: a }, resource: { type: t, id: name.trim() } };
}

/** The rules that made the outcome: the denies of a deny, the allows of an
 *  allow. The server lists every matching rule, so a deny's reasons also carry
 *  the allows it overrode. */
export function decidingReasons(d: AuthzDecision): NonNullable<AuthzDecision["reasons"]> {
  return (d.reasons ?? []).filter((r) => r.effect === d.outcome);
}

/** A list bound to the caller and what it is bound through: `"ops" → group
 *  eng`, `"base" → tenant`. */
export function bindingLine(b: AuthzAppliedBinding): string {
  return `"${b.acl}" → ${b.subject_kind}${b.subject_id ? ` ${b.subject_id}` : ""}`;
}

/** The outcome, in a sentence. */
export function outcomeNote(d: AuthzDecision, t: AppMessages = en): string {
  const m = t.myAccess;
  if (d.outcome === "no_match") {
    return d.mode === "enforce" ? m.noMatchEnforce : m.noMatchMode(d.mode);
  }
  if (d.tenant_floor) return m.tenantFloor;
  return d.outcome === "allow" ? m.allowNote : m.denyNote;
}
