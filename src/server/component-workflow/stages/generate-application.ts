import { join } from "node:path"
import { PipelineError } from "../../pipeline"
import { generateApplicationSource } from "../source-candidates"
import { appendJobLog, componentArtifact, readApprovedEvidence } from "../stage-helpers"
import { defineApplicationStage } from "./stage-factory"

export const generateApplicationStage = defineApplicationStage({
  id: "generate_application",
  depends_on: [],
  async execute({ context, services, signal, debug_dir }) {
    const { application_plan } = await readApprovedEvidence(context.job_dir)
    if (application_plan.availability === "not_present") {
      return {
        status: "completed",
        output: { available: false },
        metrics: { application_available: false, agent_attempts: 0 },
      }
    }
    const component_path = join(context.job_dir, "component.circuit.tsx")
    const component_circuit_json_path = join(context.job_dir, "component.circuit.json")
    if (
      !(await Bun.file(component_path).exists()) ||
      !(await Bun.file(component_circuit_json_path).exists())
    ) {
      throw new PipelineError({
        code: "validated_component_required",
        message: "Typical-application generation requires a validated component input bundle.",
        stage_id: "generate_application",
        operation: "load_application_component_input",
        artifact_refs: [{ path: component_path }, { path: component_circuit_json_path }],
        hint: "Run the component_generation pipeline before this pipeline.",
      })
    }
    const attempt = await generateApplicationSource({
      job_dir: context.job_dir,
      component_source_path: component_path,
      plan: application_plan,
      signal,
      use_openai: context.use_openai,
      agent_client: services.agent_client,
      debug_dir,
      on_output: (stream, message) => appendJobLog(services.job_store, context.job_id, stream, message),
    })
    const source_path = join(context.job_dir, "typical-application.circuit.tsx")
    return {
      status: "completed",
      output: { available: true, source_path },
      artifacts: [
        await componentArtifact({
          id: "application_candidate",
          path: source_path,
          media_type: "text/typescript",
          role: "generated_source",
        }),
      ],
      metrics: { application_available: true, agent_attempts: attempt.attempts },
    }
  },
})
