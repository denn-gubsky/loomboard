// How much an agent recommends an option of its question (loomcycle RFC IQ):
// the server sends `recommended`, a level from 0.0 to 1.0 by the option's
// text. It is shown as one of three bands, with the edges the loomcycle Web UI
// and the chat bridges use, so one question looks alike everywhere. A level
// never answers the question: it only changes how an option is drawn.

export type RecommendedBand = "strong" | "good" | "slight";

// recommendedBand is the band of one option, or undefined when it is unmarked.
// `levels` is read as unknown: a loomcycle older than RFC IQ sends none, and
// anything but a number above 0 leaves the option as it always was drawn.
export function recommendedBand(levels: unknown, option: string): RecommendedBand | undefined {
  if (!levels || typeof levels !== "object" || !Object.hasOwn(levels, option)) return undefined;
  const level = (levels as Record<string, unknown>)[option];
  if (typeof level !== "number" || !(level > 0)) return undefined;
  if (level >= 0.9) return "strong";
  return level >= 0.5 ? "good" : "slight";
}
