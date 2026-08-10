import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { ComponentFootprintPreviews } from "@/shared/job-types"
import { createFootprintPlanFromEvidence } from "../component-evidence"
import { createComponentSchematicPlan } from "../component-schematic-plan"
import type { ProcessRunner } from "../infrastructure/process"
import type { JobStore } from "../job-store"
import {
  buildComponentCandidate,
  type CircuitBuildRecord,
  readCircuitBuildRecord,
  validateBuiltComponent,
} from "./component-validation"
import {
  componentBuildResultRelativePath,
  componentCandidateRelativePath,
  componentValidationResultRelativePath,
} from "./component-footprint-artifacts"
import {
  type CircuitValidationRecord,
  componentFootprintPreviewsFromCatalog,
  readApprovedComponentFootprintCatalog,
  writeJson,
} from "./stage-helpers"

export interface ComponentFootprintBuild {
  footprint_id: string
  source_relative_path: string
  build_result_relative_path: string
  validation_result_relative_path: string
  build: CircuitBuildRecord
}

export async function buildComponentFootprintCandidates(input: {
  job_id: string
  job_dir: string
  job_store: JobStore
  tsci_bin: string
  process_runner: ProcessRunner
  signal: AbortSignal
  on_output: (stream: "stdout" | "stderr", message: string) => void | Promise<void>
}): Promise<ComponentFootprintBuild[]> {
  const catalog = await readApprovedComponentFootprintCatalog(input.job_dir)
  const builds: ComponentFootprintBuild[] = []
  for (const footprint of catalog.footprints) {
    const source_relative_path = componentCandidateRelativePath(catalog, footprint)
    const build_result_relative_path = componentBuildResultRelativePath(catalog, footprint)
    const validation_result_relative_path = componentValidationResultRelativePath(catalog, footprint)
    const build = await buildComponentCandidate({
      ...input,
      source_relative_path,
      output_stem: footprint.footprint_id === catalog.default_footprint_id ? "index" : footprint.footprint_id,
      build_result_relative_path,
    })
    builds.push({
      footprint_id: footprint.footprint_id,
      source_relative_path,
      build_result_relative_path,
      validation_result_relative_path,
      build,
    })
  }
  return builds
}

export async function readComponentFootprintBuilds(job_dir: string): Promise<ComponentFootprintBuild[]> {
  const catalog = await readApprovedComponentFootprintCatalog(job_dir)
  return Promise.all(
    catalog.footprints.map(async (footprint) => {
      const build_result_relative_path = componentBuildResultRelativePath(catalog, footprint)
      return {
        footprint_id: footprint.footprint_id,
        source_relative_path: componentCandidateRelativePath(catalog, footprint),
        build_result_relative_path,
        validation_result_relative_path: componentValidationResultRelativePath(catalog, footprint),
        build: await readCircuitBuildRecord(join(job_dir, build_result_relative_path)),
      }
    }),
  )
}

export async function validateComponentFootprintCandidates(input: {
  job_id: string
  job_dir: string
  job_store: JobStore
  builds: ComponentFootprintBuild[]
}): Promise<{
  summary: CircuitValidationRecord
  previews: ComponentFootprintPreviews
}> {
  const catalog = await readApprovedComponentFootprintCatalog(input.job_dir)
  const base_previews = componentFootprintPreviewsFromCatalog(catalog)
  const validations: Array<{
    footprint_id: string
    source: string
    result: CircuitValidationRecord
  }> = []
  for (const footprint of catalog.footprints) {
    const candidate = input.builds.find((build) => build.footprint_id === footprint.footprint_id)
    if (!candidate) throw new Error(`Missing build result for footprint ${footprint.footprint_id}`)
    const result = await validateBuiltComponent({
      job_id: input.job_id,
      job_dir: input.job_dir,
      job_store: input.job_store,
      build: candidate.build,
      evidence: {
        component_evidence: footprint.component_evidence,
        footprint_plan: createFootprintPlanFromEvidence(footprint.component_evidence),
        schematic_plan: createComponentSchematicPlan(footprint.component_evidence),
      },
      validation_result_relative_path: candidate.validation_result_relative_path,
      update_job_validation: footprint.footprint_id === catalog.default_footprint_id,
    })
    validations.push({
      footprint_id: footprint.footprint_id,
      source: await readFile(join(input.job_dir, candidate.source_relative_path), "utf8"),
      result,
    })
  }
  const default_validation = validations.find(
    (validation) => validation.footprint_id === catalog.default_footprint_id,
  )
  if (!default_validation) throw new Error("Component validation produced no default footprint result")
  const summary: CircuitValidationRecord = {
    version: 1,
    passed: validations.every((validation) => validation.result.passed),
    errors: validations.flatMap((validation) =>
      validation.result.errors.map((error) => `${validation.footprint_id}: ${error}`),
    ),
    circuit_json: default_validation.result.circuit_json,
  }
  await writeJson(join(input.job_dir, "component-validation.json"), summary)
  const previews: ComponentFootprintPreviews = {
    ...base_previews,
    footprints: base_previews.footprints.map((footprint) => {
      const validation = validations.find((candidate) => candidate.footprint_id === footprint.footprint_id)
      if (!validation) return footprint
      return {
        ...footprint,
        component_code: validation.source,
        circuit_json: validation.result.circuit_json,
      }
    }),
  }
  input.job_store.updateJob(input.job_id, {
    component_code: default_validation.source,
    circuit_json: default_validation.result.circuit_json,
    component_footprints: previews,
  })
  return { summary, previews }
}
