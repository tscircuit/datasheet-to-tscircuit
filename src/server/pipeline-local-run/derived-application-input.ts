import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { PipelineTaskInputEnvelope } from "@/shared/pipeline-types"
import {
  loadPipelineTaskInputBundle,
  type PipelineTaskInputBundle,
  retainPipelineTaskInputFiles,
} from "../pipeline"

export interface DerivedApplicationInputBundle {
  readonly bundle: PipelineTaskInputBundle
  cleanup(): Promise<void>
}

/**
 * Materializes the current component-only job boundary as an immutable input
 * for the first typical-application stage. This is used only when that
 * pipeline has never run and therefore has no historical retained input yet.
 */
export async function deriveApplicationInputBundle(input: {
  sourceJobId: string
  sourceJobDir: string
  localRunsRoot: string
  useOpenai: boolean
  additionalInstructions?: string
}): Promise<DerivedApplicationInputBundle> {
  await mkdir(input.localRunsRoot, { recursive: true })
  const bundleRoot = await mkdtemp(join(input.localRunsRoot, ".derived-application-input-"))
  const inputDir = join(bundleRoot, "stages", "extract_application_evidence")
  const inputPath = join(inputDir, "input.json")
  try {
    await mkdir(inputDir, { recursive: true })
    const inputFiles = await retainPipelineTaskInputFiles({
      root_dir: input.sourceJobDir,
      debug_dir: inputDir,
      objects_dir: join(bundleRoot, "input-objects"),
      excluded_roots: ["spice"],
    })
    const envelope: PipelineTaskInputEnvelope = {
      version: 2,
      kind: "pipeline_task_input",
      pipeline_id: "typical_application",
      task_id: "extract_application_evidence",
      run_id: input.sourceJobId,
      execution_context: {
        job_id: input.sourceJobId,
        job_dir: input.sourceJobDir,
        use_openai: input.useOpenai,
        invocation_id: crypto.randomUUID(),
        ...(input.additionalInstructions ? { additional_instructions: input.additionalInstructions } : {}),
      },
      depends_on: [],
      dependency_statuses: {},
      dependency_outputs: {},
      input_files: inputFiles,
    }
    await writeFile(inputPath, `${JSON.stringify(envelope, null, 2)}\n`, "utf8")
    const bundle = await loadPipelineTaskInputBundle(inputPath)
    return {
      bundle,
      cleanup: () => rm(bundleRoot, { recursive: true, force: true }),
    }
  } catch (error) {
    await rm(bundleRoot, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}
