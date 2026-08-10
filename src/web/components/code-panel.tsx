import { Check, Clipboard, Code2, Download } from "lucide-react"
import { useState } from "react"
import type { Job } from "@/shared/job-types"
import { getJobFileUrl } from "../api"

export function CodePanel({
  job,
  artifact = "component",
  local_run_id,
  footprint_id,
}: {
  job: Job
  artifact?: "component" | "typical_application"
  local_run_id?: string
  footprint_id?: string
}) {
  const [is_copied, setIsCopied] = useState(false)
  const selected_footprint = footprint_id
    ? job.component_footprints?.footprints.find((footprint) => footprint.footprint_id === footprint_id)
    : undefined
  const code =
    artifact === "component"
      ? (selected_footprint?.component_code ?? job.component_code)
      : job.typical_application_code
  if (!code) return null
  const file_name =
    artifact === "component"
      ? footprint_id
        ? `${footprint_id}.circuit.tsx`
        : "index.circuit.tsx"
      : "typical-application.circuit.tsx"

  const copyCode = async () => {
    await navigator.clipboard.writeText(code)
    setIsCopied(true)
    window.setTimeout(() => setIsCopied(false), 1500)
  }

  return (
    <div className="code-tab-content">
      <header className="card-toolbar">
        <div className="toolbar-title">
          <Code2 size={16} />
          <span>{file_name}</span>
        </div>
        <div className="code-actions">
          <button type="button" onClick={copyCode}>
            {is_copied ? <Check size={14} /> : <Clipboard size={14} />}
            {is_copied ? "Copied" : "Copy"}
          </button>
          <a
            href={getJobFileUrl(job.job_id, footprint_id ? "component_variant" : artifact, {
              local_run_id,
              ...(footprint_id ? { footprint_id } : {}),
            })}
          >
            <Download size={14} /> Download
          </a>
        </div>
      </header>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  )
}
