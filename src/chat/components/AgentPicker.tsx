import { Bot } from "lucide-react";
import { isRetiredAgent, pickableAgents, type AgentEntry } from "../hooks/useAgents";
import { useI18n } from "../i18n";

interface Props {
  value: string;
  onChange: (name: string) => void;
  agents: AgentEntry[];
  loading: boolean;
  error: string | null;
  /** Agent names to suggest when the library list is unavailable (a delegated
   *  user token can't read /v1/_library/agents) — e.g. the user's recent agents. */
  knownAgents?: string[];
  /** Which agents to offer (see ChatProps.agentFilter). */
  agentFilter?: (name: string) => boolean;
}

// Presentational agent selector. The agent list is fetched by the parent (Chat)
// so the picker and the config panel share one request. When that list can't be
// read (a user token 403s on the tenant-scoped library), fall back to a
// free-text field so the user can still name the agent they're entitled to run.
export default function AgentPicker({
  value,
  onChange,
  agents,
  loading,
  error,
  knownAgents = [],
  agentFilter,
}: Props) {
  const { t } = useI18n();
  if (error) {
    const commit = (raw: string) => {
      const name = raw.trim();
      if (name && name !== value) onChange(name);
    };
    const known = Array.from(new Set(knownAgents.filter(Boolean)));
    // Same rule as the list: a filter that matches none of them is ignored.
    const matching = agentFilter ? known.filter(agentFilter) : known;
    const suggestions = matching.length > 0 ? matching : known;
    return (
      <label className="agent-picker">
        <Bot size={16} />
        <input
          className="agent-freetext"
          list="agent-name-suggestions"
          defaultValue={value}
          placeholder={t.agents.namePlaceholder}
          aria-label={t.agents.nameLabel}
          title={t.agents.nameTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(e.currentTarget.value);
            }
          }}
          onBlur={(e) => commit(e.target.value)}
        />
        {suggestions.length > 0 && (
          <datalist id="agent-name-suggestions">
            {suggestions.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        )}
      </label>
    );
  }

  const options = pickableAgents(agents, value, agentFilter);

  return (
    <label className="agent-picker">
      <Bot size={16} />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={loading}
      >
        <option value="" disabled>
          {loading ? t.agents.loading : t.agents.select}
        </option>
        {options.map((a) => (
          <option key={a.name} value={a.name}>
            {a.name}
            {isRetiredAgent(a)
              ? ` · ${t.agents.retired}`
              : a.static_definition?.tier
                ? ` · ${a.static_definition.tier}`
                : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
