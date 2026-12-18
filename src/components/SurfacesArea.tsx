import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AppWindow, Loader2, LogOut, RefreshCw } from "lucide-react";
import {
  LoomcycleError,
  type ExposureMemberEntry,
  type ExposureMemberOutcome,
  type ExposureMemberRole,
  type ExposurePersistOnEvent,
} from "@loomcycle/client";
import { canFrame, ChatLocaleProvider, SurfaceFrame, type SurfaceHost } from "../chat";
import { describeError } from "../chat/lib/errors";
import { useLoomcycle } from "../state/connection";
import { usePinnedAppsContext } from "../state/pinnedAppsContext";
import { useAppI18n, useI18nRef, type AppI18n } from "../i18n";
import {
  keptSurfaces,
  memberId,
  renewableStarter,
  sharedSurfaces,
  type KeptSurface,
  type SharedSurface,
  type SurfacesApi,
} from "../lib/surfaces";

// The Pages view (loomcycle RFC IH; plan /loomboard/plans/shared-surfaces):
// the FluidUI pages other people of the tenant shared with this user, and
// this user's own kept pages, which outlive the run that drew them. A page is
// framed with this user's own bearer, as any page; the server decides what a
// viewer may do, and the strip above the frame only says who shared it.

/** The view, on the connected client and the app's page host. */
export default function SurfacesArea() {
  const client = useLoomcycle();
  const { host } = usePinnedAppsContext();
  return <SurfacesPane api={client} host={host} />;
}

type Tab = "shared" | "kept";

interface Lists {
  shared: SharedSurface[];
  kept: KeptSurface[];
}

export function SurfacesPane({ api, host }: { api: SurfacesApi; host: SurfaceHost | null }) {
  const { t, locale } = useAppI18n();
  const i18n = useI18nRef();
  const s = t.surfaces;
  const [tab, setTab] = useState<Tab>("shared");
  const [lists, setLists] = useState<Lists | null>(null);
  const [error, setError] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [openId, setOpenId] = useState<string>();
  const reload = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    let live = true;
    Promise.all([api.listExposures({ shared: true }), api.listExposures({ persistent: true })]).then(
      ([shared, persistent]) => {
        if (!live) return;
        setLists({ shared: sharedSurfaces(shared), kept: keptSurfaces(persistent) });
        setError(undefined);
      },
      (e: unknown) => live && setError(describeError(e, i18n.current.chatT)),
    );
    return () => {
      live = false;
    };
  }, [api, reloadKey, i18n]);

  const heading = (
    <header className="apps-pane__bar">
      <h2>{t.nav.surfaces.label}</h2>
      <button type="button" className="btn-ghost sm" onClick={reload} title={t.common.refresh}>
        <RefreshCw size={14} /> {t.common.refresh}
      </button>
    </header>
  );
  const pick = (next: Tab) => {
    setTab(next);
    setOpenId(undefined);
  };
  const shared = tab === "shared" ? lists?.shared.find((r) => r.exposureId === openId) : undefined;
  const kept = tab === "kept" ? lists?.kept.find((r) => r.exposureId === openId) : undefined;
  const gone = () => {
    setOpenId(undefined);
    reload();
  };

  return (
    // The pages' frames are the chat's, outside any <Chat>: they take the language here.
    <ChatLocaleProvider locale={locale}>
      <section className="apps-pane surfaces-pane">
        {heading}
        <div className="surfaces-tabs" role="tablist" aria-label={t.nav.surfaces.label}>
          {(["shared", "kept"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className="surfaces-tab" onClick={() => pick(k)}>
              {k === "shared" ? s.sharedTab : s.keptTab}
              {lists && <span className="surfaces-tab__count">{lists[k].length}</span>}
            </button>
          ))}
        </div>
        <p className="apps-pane__note">{tab === "shared" ? s.sharedNote : s.keptNote}</p>
        {error ? (
          <p className="apps-pane__error" role="alert">
            {error}
          </p>
        ) : lists === null ? (
          <p className="apps-pane__note apps-pane__loading">
            <Loader2 size={16} className="spin" /> {t.common.loading}
          </p>
        ) : (
          <div className="surfaces-body">
            <SurfaceList tab={tab} lists={lists} openId={openId} onOpen={setOpenId} />
            <div className="surfaces-detail">
              {shared ? (
                <SharedDetail key={shared.exposureId} surface={shared} api={api} host={host} onGone={gone} />
              ) : kept ? (
                <KeptDetail key={kept.exposureId} surface={kept} api={api} host={host} onChanged={reload} onGone={gone} />
              ) : (
                <p className="apps-pane__note">{(tab === "shared" ? lists.shared : lists.kept).length ? s.pick : null}</p>
              )}
            </div>
          </div>
        )}
      </section>
    </ChatLocaleProvider>
  );
}

function SurfaceList({
  tab,
  lists,
  openId,
  onOpen,
}: {
  tab: Tab;
  lists: Lists;
  openId: string | undefined;
  onOpen: (id: string) => void;
}) {
  const { t, chatT, locale } = useAppI18n();
  const s = t.surfaces;
  const rows = tab === "shared" ? lists.shared : lists.kept;
  if (rows.length === 0) return <p className="apps-pane__note surfaces-empty">{tab === "shared" ? s.sharedEmpty : s.keptEmpty}</p>;
  return (
    <ul className="surfaces-list">
      {rows.map((r) => (
        <li key={r.exposureId}>
          <button
            type="button"
            className={`surfaces-row${r.exposureId === openId ? " open" : ""}`}
            aria-current={r.exposureId === openId}
            onClick={() => onOpen(r.exposureId)}
          >
            <AppWindow size={15} aria-hidden />
            <span className="surfaces-row__text">
              <strong>{r.title || chatT.surface.untitled}</strong>
              <span>{"owner" in r ? sharedLine(r, t) : keptLine(r, t, locale)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function sharedLine(r: SharedSurface, t: AppI18n["t"]): string {
  const s = t.surfaces;
  return [s.sharedBy(r.owner), roleWord(r.role, t), r.agent && s.byAgent(r.agent)].filter(Boolean).join(" · ");
}

function keptLine(r: KeptSurface, t: AppI18n["t"], locale: string): string {
  const s = t.surfaces;
  const state =
    r.ownerState === "run" ? s.held : r.parkedSince ? s.parkedSince(when(r.parkedSince, locale)) : s.parked;
  return r.queuedEvents ? `${state} · ${s.queued(r.queuedEvents)}` : state;
}

function roleWord(role: ExposureMemberRole | undefined, t: AppI18n["t"]): string {
  return role === "viewer" ? t.surfaces.viewer : t.surfaces.participant;
}

function when(iso: string, locale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

/** A refusal in words: the RFC IH codes this view can meet, else the
 *  runtime's own message. */
function refusalText(e: unknown, { t, chatT }: AppI18n): string {
  const code = e instanceof LoomcycleError ? e.code : undefined;
  if (code === "sharing_off") return t.surfaces.sharingOff;
  if (code === "feeds_shared") return t.surfaces.feedsShared;
  if (code === "member_limit") return t.surfaces.memberLimit;
  return describeError(e, chatT);
}

/** A two-step action: the button, then a line asking to confirm it. */
function Confirmed({
  label,
  question,
  icon,
  run,
}: {
  label: string;
  question: string;
  icon?: ReactNode;
  run: () => Promise<unknown>;
}) {
  const { t } = useAppI18n();
  const i18n = useI18nRef();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (!asking) {
    return (
      <button type="button" className="btn-ghost sm" onClick={() => setAsking(true)}>
        {icon} {label}
      </button>
    );
  }
  return (
    <div className="apps-confirm" role="group" aria-label={label}>
      <p>{question}</p>
      <button
        type="button"
        className="apps-confirm__go"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(undefined);
          try {
            await run();
          } catch (e) {
            setError(refusalText(e, i18n.current));
            setBusy(false);
          }
        }}
      >
        {t.surfaces.confirm}
      </button>
      <button type="button" className="btn-ghost sm" disabled={busy} onClick={() => setAsking(false)}>
        {t.common.cancel}
      </button>
      {error && (
        <p className="apps-pane__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SharedDetail({
  surface,
  api,
  host,
  onGone,
}: {
  surface: SharedSurface;
  api: SurfacesApi;
  host: SurfaceHost | null;
  onGone: () => void;
}) {
  const { t } = useAppI18n();
  const s = t.surfaces;
  return (
    <div className="surfaces-open">
      <div className="surfaces-open__actions">
        <Confirmed
          label={s.leave}
          question={s.leaveQuestion}
          icon={<LogOut size={14} aria-hidden />}
          run={async () => {
            await api.leaveExposure(surface.exposureId);
            onGone();
          }}
        />
      </div>
      {canFrame(host) ? (
        <SurfaceFrame
          host={host}
          exposureId={surface.exposureId}
          title={surface.title}
          agent={surface.agent}
          fluid
          sharedBy={{ owner: surface.owner, role: surface.role }}
          onClosed={onGone}
        />
      ) : (
        <p className="apps-pane__note">{s.cannotFrame}</p>
      )}
    </div>
  );
}

function KeptDetail({
  surface,
  api,
  host,
  onChanged,
  onGone,
}: {
  surface: KeptSurface;
  api: SurfacesApi;
  host: SurfaceHost | null;
  onChanged: () => void;
  onGone: () => void;
}) {
  const { t } = useAppI18n();
  const i18n = useI18nRef();
  const s = t.surfaces;
  const [onEvent, setOnEvent] = useState<ExposurePersistOnEvent>(surface.onEvent);
  const [error, setError] = useState<string>();

  async function changeOnEvent(next: ExposurePersistOnEvent) {
    const was = onEvent;
    setOnEvent(next);
    setError(undefined);
    try {
      await api.updateExposurePersist(surface.exposureId, { on_event: next });
      onChanged();
    } catch (e) {
      setOnEvent(was);
      setError(refusalText(e, i18n.current));
    }
  }

  return (
    <div className="surfaces-open">
      {canFrame(host) ? (
        <SurfaceFrame host={host} exposureId={surface.exposureId} title={surface.title} fluid onClosed={onGone} />
      ) : (
        <p className="apps-pane__note">{s.cannotFrame}</p>
      )}
      <fieldset className="surfaces-field">
        <legend>{s.onEvent}</legend>
        {(["queue", "start"] as const).map((v) => (
          <label key={v}>
            <input
              type="radio"
              name={`on-event-${surface.exposureId}`}
              checked={onEvent === v}
              onChange={() => void changeOnEvent(v)}
            />{" "}
            {v === "queue" ? s.onEventQueue : s.onEventStart}
          </label>
        ))}
        {onEvent === "start" && surface.starterState && (
          <StarterWarning surface={surface} onRenew={() => changeOnEvent("start")} />
        )}
        {error && (
          <p className="apps-pane__error" role="alert">
            {error}
          </p>
        )}
      </fieldset>
      <MembersEditor exposureId={surface.exposureId} api={api} />
      <div className="surfaces-open__actions">
        <Confirmed
          label={s.stopKeeping}
          question={s.stopKeepingQuestion}
          run={async () => {
            const r = await api.updateExposurePersist(surface.exposureId, { persist: false });
            if (r.state === "closed") onGone();
            else onChanged();
          }}
        />
        <Confirmed
          label={s.close}
          question={s.closeQuestion}
          run={async () => {
            await api.closeExposure(surface.exposureId);
            onGone();
          }}
        />
      </div>
    </div>
  );
}

/** Why a member's action would not start the agent now, and, when saving
 *  the choice again mends it, the button that does. */
function StarterWarning({ surface, onRenew }: { surface: KeptSurface; onRenew: () => Promise<void> }) {
  const s = useAppI18n().t.surfaces;
  const [busy, setBusy] = useState(false);
  if (surface.starterState === "unknown") return <p className="apps-pane__note">{s.starterUnknown}</p>;
  const why = surface.starterReason && s.starterWhy[surface.starterReason];
  return (
    <div className="apps-pane__error" role="status">
      <p>
        {s.starterStale}
        {why ? `: ${why}.` : "."}
      </p>
      {renewableStarter(surface) && (
        <button
          type="button"
          className="btn-ghost sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onRenew().finally(() => setBusy(false));
          }}
        >
          {s.starterRenew}
        </button>
      )}
    </div>
  );
}

/** A kept page's members: who may open it and in which role. Only its owner
 *  reads and changes them; the server checks every entry. */
function MembersEditor({ exposureId, api }: { exposureId: string; api: SurfacesApi }) {
  const { t, locale } = useAppI18n();
  const i18n = useI18nRef();
  const s = t.surfaces;
  const [entries, setEntries] = useState<ExposureMemberEntry[] | null>(null);
  const [error, setError] = useState<string>();
  const [refused, setRefused] = useState<string[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [kind, setKind] = useState<"user" | "group">("user");
  const [raw, setRaw] = useState("");
  const [role, setRole] = useState<ExposureMemberRole>("viewer");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.exposureMembers(exposureId).then(
      (r) => {
        if (!live) return;
        setEntries(r.members ?? []);
        setError(undefined);
      },
      (e: unknown) => live && setError(refusalText(e, i18n.current)),
    );
    return () => {
      live = false;
    };
  }, [api, exposureId, reloadKey, i18n]);

  async function change(run: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await run();
      setReloadKey((k) => k + 1);
    } catch (e) {
      setError(refusalText(e, i18n.current));
    } finally {
      setBusy(false);
    }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const id = memberId(raw);
    if (!id) {
      setRefused([s.badId]);
      return;
    }
    setRefused([]);
    void change(async () => {
      const r = await api.setExposureMembers(exposureId, [{ kind, id, role }], { mode: "add" });
      const no = r.members.filter((m) => m.status === "refused");
      setRefused(no.map((m) => s.refused(m.id, refusalWord(m, t))));
      if (no.length === 0) setRaw("");
    });
  }

  const kindWord = (k: ExposureMemberEntry["kind"]) => (k === "group" ? s.kindGroup : k === "run" ? s.kindRun : s.kindUser);

  return (
    <section className="surfaces-members" aria-label={s.members}>
      <h3>{s.members}</h3>
      {error && (
        <p className="apps-pane__error" role="alert">
          {error}
        </p>
      )}
      {entries !== null &&
        (entries.length === 0 ? (
          <p className="apps-pane__note">{s.noMembers}</p>
        ) : (
          <ul className="surfaces-members__list">
            {entries.map((m) => (
              <li key={`${m.kind}:${m.id}`}>
                <span>
                  {kindWord(m.kind)} <code>{m.id}</code> · {roleWord(m.role, t)}
                  {m.expires_at && ` · ${s.until(when(m.expires_at, locale))}`}
                </span>
                <button
                  type="button"
                  className="btn-ghost sm"
                  disabled={busy}
                  title={s.removeTitle(m.id)}
                  aria-label={s.removeTitle(m.id)}
                  onClick={() => void change(async () => void (await api.removeExposureMembers(exposureId, [{ kind: m.kind, id: m.id }])))}
                >
                  {s.remove}
                </button>
              </li>
            ))}
          </ul>
        ))}
      <form className="surfaces-members__add" onSubmit={add}>
        <select aria-label={s.kindUser + " / " + s.kindGroup} value={kind} onChange={(e) => setKind(e.target.value as "user" | "group")}>
          <option value="user">{s.kindUser}</option>
          <option value="group">{s.kindGroup}</option>
        </select>
        <input aria-label={s.memberId} placeholder={s.memberId} value={raw} onChange={(e) => setRaw(e.target.value)} />
        <select aria-label={s.role} value={role} onChange={(e) => setRole(e.target.value as ExposureMemberRole)}>
          <option value="viewer">{s.viewer}</option>
          <option value="participant">{s.participant}</option>
        </select>
        <button type="submit" className="btn-ghost sm" disabled={busy}>
          {s.add}
        </button>
      </form>
      {refused.map((line) => (
        <p key={line} className="apps-pane__error" role="alert">
          {line}
        </p>
      ))}
    </section>
  );
}

function refusalWord(m: ExposureMemberOutcome, t: AppI18n["t"]): string {
  if (m.error === "member_not_found") return t.surfaces.notFound;
  if (m.error === "acl_denied") return t.surfaces.aclDenied;
  return m.error ?? "";
}
