import { useCallback, useEffect, useMemo, useState } from "react";
import {
  TEAM_TEMPLATES,
  resolveWorkflowMessages,
  WorkflowCanvas,
  type DocumentTarget,
  type RunChatTarget,
  type SavedTeam,
  type TeamSummary,
  type TeamTemplate,
} from "@loomboard/workflow";
import { workflowDataLayer } from "@loomboard/workflow/loomcycle";
import "@loomcycle/code-editor/styles.css";
import "@loomboard/workflow/styles.css";
import { useConnection, useLoomcycle } from "../../state/connection";
import { runChatFolder, runLineFolder } from "../../chat";
import { buildConnection } from "../../lib/buildConnection";
import { RunChatPane } from "./RunChatPane";
import { useAppI18n } from "../../i18n";
import { rich } from "../../i18n/rich";

// The Canvas surface (RFC CZ P0): a graph editor for TeamDef workflows.
//
// This is the FIRST consumer of @loomboard/workflow and exists partly to keep
// the package honest — it is developed here, published to npm, and only then
// integrated into loomcycle's own console, so if the injected data layer is
// awkward to bind we find out in this file rather than in the other repo.
//
// Deliberately thin: team selection (an existing team, or a new one from a
// template), plus the one thing the package cannot carry — a chat for a member
// run in Run mode. Everything about the graph — editing, validation, layout,
// save — belongs to the package.

export default function CanvasArea({ onOpenDocument }: { onOpenDocument?: (target: DocumentTarget) => void }) {
  const client = useLoomcycle();
  const { t, locale } = useAppI18n();
  // The canvas's own pack, for the team templates this header lists.
  const wf = useMemo(() => resolveWorkflowMessages(locale), [locale]);
  const dataLayer = useMemo(
    () => workflowDataLayer(client, { messages: t.canvas, lineFolder: runLineFolder, chatFolder: runChatFolder }),
    [client, t],
  );
  // Run mode's chat for a member run: the app's own <Chat>, which the package
  // does not carry (it renders whatever the host gives it).
  const { settings, signIn } = useConnection();
  const connection = useMemo(() => (settings ? buildConnection(settings, signIn) : null), [settings, signIn]);
  const renderRunChat = useCallback(
    (target: RunChatTarget) => (connection ? <RunChatPane connection={connection} client={client} target={target} /> : null),
    [connection, client],
  );

  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  // Bumped after a save so the team list picks up the new version count.
  const [reloadKey, setReloadKey] = useState(0);
  // A new team being built: not on the runtime until its first save. `n`
  // makes picking the same template twice a fresh canvas.
  const [draft, setDraft] = useState<{ template: TeamTemplate; n: number }>();
  // A save under a new name (a new team's first, or "Save as new team") opens
  // that team.
  const onSaved = useCallback((saved: SavedTeam) => {
    setDraft(undefined);
    setSelected(saved.name);
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    dataLayer
      .listTeams()
      .then((list) => {
        if (cancelled) return;
        setTeams(list);
        setError(undefined);
        // Open the first team automatically: an empty canvas with a dropdown
        // is a worse first impression than a real graph.
        setSelected((cur) => cur ?? list[0]?.name);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [dataLayer, reloadKey]);

  return (
    <div className="canvas-area">
      <header className="canvas-area__bar">
        <label>
          {t.canvas.team}{" "}
          <select
            value={draft ? "" : (selected ?? "")}
            onChange={(e) => {
              setDraft(undefined);
              setSelected(e.target.value || undefined);
            }}
            disabled={loading || !teams.length}
          >
            {!teams.length && <option value="">{loading ? t.tiles.loading : t.canvas.noTeams}</option>}
            {draft && teams.length > 0 && <option value="">({t.canvas.newUnsaved})</option>}
            {teams.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
                {t.latest_version ? ` (v${t.latest_version})` : ""}
              </option>
            ))}
          </select>
        </label>
        <select
          aria-label={t.canvas.newTeam}
          value=""
          onChange={(e) => {
            const template = TEAM_TEMPLATES.find((t) => t.id === e.target.value);
            if (template) setDraft((d) => ({ template, n: (d?.n ?? 0) + 1 }));
          }}
        >
          <option value="">{t.canvas.newTeamOption}</option>
          {TEAM_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {wf.templates[t.id]?.label ?? t.label} — {wf.templates[t.id]?.hint ?? t.hint}
            </option>
          ))}
        </select>
        {error && <span className="canvas-area__error">{error}</span>}
      </header>

      {draft ? (
        <WorkflowCanvas
          key={`new:${draft.template.id}:${draft.n}`}
          dataLayer={dataLayer}
          template={draft.template.definition}
          locale={locale}
          onSaved={onSaved}
          renderRunChat={connection ? renderRunChat : undefined}
          onOpenDocument={onOpenDocument}
        />
      ) : selected ? (
        <WorkflowCanvas
          // Remounting on the team name is intentional: the canvas holds the
          // loaded graph and its stale-parent baseline, and switching teams
          // must not carry either across.
          key={selected}
          dataLayer={dataLayer}
          teamName={selected}
          locale={locale}
          onSaved={onSaved}
          renderRunChat={connection ? renderRunChat : undefined}
          onOpenDocument={onOpenDocument}
        />
      ) : (
        !loading && (
          <p className="canvas-area__empty">
            {rich(t.canvas.empty, { newTeam: <strong>{t.canvas.newTeamOption}</strong> })}
          </p>
        )
      )}
    </div>
  );
}
