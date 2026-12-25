import type { LoomcycleClient, DocumentToolInput } from "@loomcycle/client";
import type { BoardScope } from "@loomboard/workflow/loomcycle";

// The workflow board's writes through the loomcycle Document tool; its reads
// are the canvas binding's (@loomboard/workflow/loomcycle). A board is any
// Document; its chunks are the tasks; `chunk.status` is the kanban column.

export function updateChunkStatus(
  client: LoomcycleClient,
  scope: BoardScope,
  id: string,
  revision: number,
  status: string,
): Promise<unknown> {
  return client.document({ op: "update_chunk", scope, id, revision, status } as DocumentToolInput);
}

export function updateChunkFields(
  client: LoomcycleClient,
  scope: BoardScope,
  id: string,
  revision: number,
  fields: Record<string, unknown>,
): Promise<unknown> {
  return client.document({ op: "update_chunk", scope, id, revision, fields } as DocumentToolInput);
}
