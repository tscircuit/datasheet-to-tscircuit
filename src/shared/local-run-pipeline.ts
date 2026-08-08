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
  const selected_stage_index = local_run.task_id
    ? pipeline.stages.findIndex((stage_id) => stage_id === local_run.task_id)
    : -1
  const stage_results: Record<string, PublicPipelineStage> = {}
  for (const [stage_index, stage_id] of pipeline.stages.entries()) {
    const value = local_run.stage_results[stage_id]
    if (!isRecord(value) || typeof value.status !== "string" || !PIPELINE_STAGE_STATUSES.has(value.status)) {
      continue
    }
    const inherited_completion =
      local_run.mode !== "pipeline" && selected_stage_index >= 0 && stage_index < selected_stage_index
    const normalized_status = inherited_completion
      ? "completed"
      : value.status === "skipped"
        ? "pending"
        : (value.status as PublicPipelineStage["status"])
    const retained_details = normalized_status === value.status
    const error = isRecord(value.error) && typeof value.error.message === "string" ? value.error : undefined
    stage_results[stage_id] = {
      stage_id,
      status: normalized_status,
      debug_ref: typeof value.debug_ref === "string" ? value.debug_ref : "",
      ...(retained_details && typeof value.started_at === "string" ? { started_at: value.started_at } : {}),
      ...(retained_details && typeof value.completed_at === "string"
        ? { completed_at: value.completed_at }
        : {}),
      ...(retained_details && typeof value.duration_ms === "number"
        ? { duration_ms: value.duration_ms }
        : {}),
      ...(retained_details && typeof value.reason === "string" ? { reason: value.reason } : {}),
      ...(retained_details && error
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
