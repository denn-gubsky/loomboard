import { Fragment, createElement, type ReactNode } from "react";

/** A message with elements in it: `{name}` in the template is replaced by
 *  `parts.name`, so a language places a <code> or a link where its own word
 *  order needs it. An unknown `{name}` is left as written. */
export function rich(template: string, parts: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{\w+\})/).map((piece, i) => {
    const m = /^\{(\w+)\}$/.exec(piece);
    const node = m && m[1] in parts ? parts[m[1]] : piece;
    return createElement(Fragment, { key: i }, node);
  });
}
