import type { PublicPipelineSnapshot, PublicPipelineStage } from "./job-types"
import type { LocalRunSummary } from "./local-run"
import { PIPELINE_DEBUG_CATALOG } from "./pipeline-debug"

const PIPELINE_STAGE_STATUSES = new Set(["pending", "running", "completed", "skipped", "failed", "cancelled"])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Projects retained execution results into the same public workflow state used by a live run. */
export function projectLocalPipelineSnapshot(local_run: LocalRunSummary): PublicPipelineSnapshot | undefined {
  const pipeline = PIPELINE_DEBUG_CATALOG.find(({ pipeline_id }) => pipeline_id === local_run.pipeline_id)
  if (!pipeline || !isRecord(local_run.stage_results)) return undefined
  const stage_results: Record<string, PublicPipelineStage> = {}
  for (const stage_id of pipeline.stages) {
    const value = local_run.stage_results[stage_id]
    if (!isRecord(value) || typeof value.status !== "string" || !PIPELINE_STAGE_STATUSES.has(value.status)) {
      continue
    }
    const error = isRecord(value.error) && typeof value.error.message === "string" ? value.error : undefined
    stage_results[stage_id] = {
      stage_id,
      status: value.status as PublicPipelineStage["status"],
      debug_ref: typeof value.debug_ref === "string" ? value.debug_ref : "",
      ...(typeof value.started_at === "string" ? { started_at: value.started_at } : {}),
      ...(typeof value.completed_at === "string" ? { completed_at: value.completed_at } : {}),
      ...(typeof value.duration_ms === "number" ? { duration_ms: value.duration_ms } : {}),
      ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
      ...(error
        ? {
            error: {
              code: typeof error.code === "string" ? error.code : "local_stage_failed",
              message: error.message as string,
              operation: typeof error.operation === "string" ? error.operation : stage_id,
              retryable: error.retryable === true,
              ...(typeof error.hint === "string" ? { hint: error.hint } : {}),
            },
          }
        : {}),
    }
  }
  return {
    pipeline_id: local_run.pipeline_id,
    status: local_run.status,
    sequence: Object.keys(stage_results).length,
    started_at: local_run.created_at,
    updated_at: local_run.completed_at ?? local_run.created_at,
    stage_results,
  }
}
