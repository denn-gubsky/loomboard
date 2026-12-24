import type { NodeStops } from "../lib/flow";
import { useWorkflowI18n } from "../i18n";

// A node's stops: where a person wants a walk to wait for them. Drawn faint
// until armed, because most nodes carry none and the graph should not shout.

export function StopToggles({ state, stops }: { state: string; stops: NodeStops }) {
  const { t } = useWorkflowI18n();
  return (
    <div className="lb-wf-node__stops">
      {stops.phases.map(({ phase, armed }) => {
        const pause = phase === "before_dispatch";
        const title = pause ? t.stops.pauseTitle : t.stops.reviewTitle;
        return (
          <button
            key={phase}
            type="button"
            className="lb-wf-stop nodrag"
            aria-pressed={armed}
            aria-label={pause ? t.stops.pauseLabel(state) : t.stops.reviewLabel(state)}
            title={!pause && armed && stops.live ? `${title} ${t.stops.releasesHeld}` : title}
            disabled={stops.disabled}
            // The node under the button would take both as "select me".
            onClick={(e) => {
              e.stopPropagation();
              stops.onToggle(phase);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") e.stopPropagation();
            }}
          >
            {pause ? t.stops.pause : t.stops.review}
          </button>
        );
      })}
    </div>
  );
}
