import JSZip from "jszip"
import { JobStore } from "@/server/job-store"
import { createJobDownloadPackage } from "@/server/job-api/create-job-download-package"
import { publishCommittedEvidenceFixture } from "./fixtures/committed-evidence"
import type { CircuitJson } from "circuit-json"
import { getPinoutEvidenceErrors } from "@/server/component-evidence"
import type { ComponentEvidence } from "@/server/component-evidence"
import { expect, test } from "bun:test"
import { copyFile, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  applyDecouplingRequirements,
  parseDecouplingRequirements,
} from "@/server/component-evidence/decoupling-requirements"
import { createComponentDatasheetRecords } from "@/server/component-workflow/component-datasheet-records"
import { extractDecouplingRequirements } from "@/server/component-workflow/extract-decoupling-requirements"
import { BunProcessRunner } from "@/server/infrastructure/process"
import { tps63001Catalog } from "./fixtures/decoupling/tps63001-catalog"

const quote =
  "For the output capacitor, use of a small ceramic capacitors placed as close as possible to the VOUT and PGND pins of the IC is recommended."
const requirement = { footprint_id: "drc", pin_number: "1", source_page: 1, quote }

function componentCircuitJson(evidence: ComponentEvidence): CircuitJson {
  return [
    {
      type: "source_component",
      ftype: "simple_chip",
      source_component_id: "U1",
      name: "U1",
      manufacturer_part_number: "TPS63001DRCR",
    },
    ...evidence.pinout.pins.map((pin) => ({
      type: "source_port" as const,
      source_component_id: "U1",
      source_port_id: `U1_${pin.number}`,
      name: pin.labels[0]!,
      pin_number: Number(pin.number),
      requires_power: pin.role === "power_input",
      provides_power: pin.role === "power_output",
      requires_ground: pin.role === "ground",
      should_have_decoupling_capacitor: pin.electrical_attributes?.should_have_decoupling_capacitor,
    })),
  ]
}

test("capacitor requirements accept only existing physical supply pins and leave pinout and geometry intact", () => {
  const catalog = tps63001Catalog()
  const requirements = parseDecouplingRequirements({ version: 1, requirements: [requirement] }, catalog)
  const enriched = applyDecouplingRequirements(catalog, requirements)
  const original = catalog.footprints[0]!.component_evidence
  const accepted = enriched.footprints[0]!.component_evidence
  expect(accepted.footprint).toEqual(original.footprint)
  expect(accepted.pinout.pins.map((pin) => [pin.number, pin.labels, pin.role])).toEqual(
    original.pinout.pins.map((pin) => [pin.number, pin.labels, pin.role]),
  )
  expect(accepted.pinout.pins[0]!.electrical_attributes?.should_have_decoupling_capacitor).toBe(true)
  expect(accepted.pinout.pins[0]!.sources).toContainEqual({
    page: 1,
    method: "pdf_text",
    confidence: "high",
    note: quote,
  })
  for (const invalid of [
    { pin_number: "VIN" },
    { pin_number: "3" },
    { pin_number: "99" },
    { footprint_id: "unknown" },
    { source_page: 0 },
    { quote: "assume decoupling" },
    { is_output: true },
  ]) {
    expect(() =>
      parseDecouplingRequirements({ version: 1, requirements: [{ ...requirement, ...invalid }] }, catalog),
    ).toThrow()
  }
  expect(() =>
    parseDecouplingRequirements({ version: 1, requirements: [requirement, requirement] }, catalog),
  ).toThrow("Duplicate")
  expect(
    applyDecouplingRequirements(enriched, []).footprints[0]!.component_evidence.pinout.pins[0]!
      .electrical_attributes,
  ).toBeUndefined()
})

test("the focused pass repairs printed-page mistakes and false quotations and verifies the accepted claim with real PDF tools", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "datasheet-decoupling-"))
  const prompts: string[] = []
  try {
    await copyFile(
      join(import.meta.dir, "fixtures/decoupling/tps63001-page-12.pdf"),
      join(workspace, "datasheet.pdf"),
    )
    const requirements = await extractDecouplingRequirements({
      workspace,
      catalog: tps63001Catalog(),
      signal: new AbortController().signal,
      use_openai: false,
      debug_dir: join(workspace, "debug"),
      process_runner: new BunProcessRunner(),
      on_output: () => {},
      agent_client: {
        async run(request) {
          prompts.push(request.prompt)
          expect(request.phase_label).toBe("Supply capacitor requirement extraction")
          const pins = await Bun.file(join(request.workspace, "supply-pins.json")).json()
          expect(pins[0].pins.map((pin: { number: string }) => pin.number)).toEqual(["1", "5", "8"])
          await Bun.write(
            join(request.workspace, "decoupling-requirements.json"),
            JSON.stringify({
              version: 1,
              requirements: [
                {
                  ...requirement,
                  source_page: prompts.length === 1 ? 12 : 1,
                  quote:
                    prompts.length === 2
                      ? "This sentence is fabricated and does not occur in the manufacturer document."
                      : quote,
                },
              ],
            }),
          )
          return { attempts: 1, duration_ms: 1, output_tail: "" }
        },
      },
    })
    expect(requirements).toEqual([requirement])
    expect(prompts).toHaveLength(3)
    expect(prompts[1]).toContain("PDF file page 12 could not be read")
    expect(prompts[2]).toContain("quote does not occur on PDF page 1")
    const catalog = applyDecouplingRequirements(tps63001Catalog(), requirements)
    const files = createComponentDatasheetRecords({ catalog, source_pdf_sha256: "a".repeat(64) })
    const datasheet = JSON.parse(files.find((file) => file.path.endsWith("/datasheet.json"))!.content)
    expect(datasheet.manufacturer_part_number).toBe("TPS63001DRCR")
    expect(datasheet.pin_attributes.pin1.shouldHaveDecouplingCapacitor).toBe(true)
    expect(datasheet.pin_attributes.pin3.requiresGround).toBe(true)
    expect(datasheet.pin_attributes.pin5.requiresPower).toBe(true)
    expect(datasheet.pin_attributes.pin8.shouldHaveDecouplingCapacitor).toBeUndefined()
    expect(JSON.stringify(datasheet)).not.toContain("isUsing")
    const pins = JSON.parse(files.find((file) => file.path.endsWith("/pins.json"))!.content)
    expect(pins).toHaveLength(11)
    expect(pins[6].name).toEqual(["PS/SYNC"])
    expect(files.find((file) => file.path.endsWith("component-evidence.json"))!.content).toContain(quote)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test("component validation rejects a generator that drops accepted capacitor intent", () => {
  const evidence = applyDecouplingRequirements(tps63001Catalog(), [requirement]).footprints[0]!
    .component_evidence
  const circuit_json = componentCircuitJson(evidence)
  const output_pin = circuit_json.find(
    (element) => element.type === "source_port" && element.pin_number === 1,
  )
  if (output_pin?.type !== "source_port") throw new Error("Output pin is missing")
  delete output_pin.should_have_decoupling_capacitor
  expect(getPinoutEvidenceErrors(evidence, circuit_json)).toEqual([
    "pin 1 role power_output requires should_have_decoupling_capacitor=true, found false",
  ])
  output_pin.should_have_decoupling_capacitor = true
  expect(getPinoutEvidenceErrors(evidence, circuit_json)).toEqual([])
})

test("metadata export preserves physical ball identities and omits ambiguous package paths", () => {
  const catalog = tps63001Catalog()
  const footprint = catalog.footprints[0]!
  // Synthetic format cases exercise identities, not a manufacturer package claim.
  footprint.component_evidence.pinout.pins[0]!.number = "A1"
  footprint.component_evidence.footprint.pads[0]!.pin = "A1"
  footprint.component_evidence.pinout.pins[1]!.role = "no_connect"
  footprint.component_evidence.pinout.pins[5]!.electrical_attributes = { open_drain: true }
  const files = createComponentDatasheetRecords({ catalog, source_pdf_sha256: "a".repeat(64) })
  const metadata = JSON.parse(files.find((file) => file.path.endsWith("/datasheet.json"))!.content)
  const pins = JSON.parse(files.find((file) => file.path.endsWith("/pins.json"))!.content)
  expect(pins[0].pin_number).toBe("A1")
  expect(metadata.pin_attributes.pinA1.providesPower).toBe(true)
  expect(metadata.pin_attributes.pin2.doNotConnect).toBe(true)
  expect(metadata.pin_attributes.pin6.canUseOpenDrain).toBe(true)
  expect(metadata.pin_attributes.pin6.isUsingOpenDrain).toBeUndefined()
  catalog.footprints.push({ ...structuredClone(footprint), footprint_id: "second-package" })
  expect(createComponentDatasheetRecords({ catalog, source_pdf_sha256: "a".repeat(64) })).toEqual([])
  footprint.component_evidence.ordering_code!.value = "TPS63001/DRCR"
  catalog.footprints[1]!.component_evidence.ordering_code!.value = "TPS63001-DRCR"
  expect(createComponentDatasheetRecords({ catalog, source_pdf_sha256: "a".repeat(64) })).toEqual([])
})

test("the ordinary TSX download includes catalog records from the immutable evidence revision", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "datasheet-capacitor-download-"))
  try {
    const evidence = applyDecouplingRequirements(tps63001Catalog(), [requirement]).footprints[0]!
      .component_evidence
    await publishCommittedEvidenceFixture({
      job_dir: workspace,
      component_evidence: evidence,
      application_plan: {
        version: 4,
        availability: "not_present",
        title: "No application in the selected excerpt",
        description: "Only the capacitor-selection passage is under test.",
        source_references: [{ page: 1, method: "pdf_text", confidence: "high" }],
        searched_sections: ["Capacitor selection"],
        components: [],
        connections: [],
      },
    })
    const component_code =
      'export default () => <chip name="U1" manufacturerPartNumber="TPS63001DRCR" pinAttributes={{ pin1: { shouldHaveDecouplingCapacitor: true } }} />'
    await Bun.write(join(workspace, "component.circuit.tsx"), component_code)
    const store = new JobStore()
    store.createJob({ job_id: "capacitor_download", job_dir: workspace, file_name: "TPS63001.pdf" })
    store.updateJob("capacitor_download", {
      component_ready: true,
      component_code,
      circuit_json: componentCircuitJson(evidence),
    })
    await Bun.write(join(workspace, "component-evidence.json"), "tampered compatibility mirror")
    const job = store.getJob("capacitor_download")
    if (!job) throw new Error("Download job is missing")
    const download = await createJobDownloadPackage({ file_kind: "component_tsx", job, job_dir: workspace })
    expect(download).toBeDefined()
    if (!download) throw new Error("No component archive")
    const archive = await JSZip.loadAsync(download.artifact_bytes)
    expect(await archive.file("index.circuit.tsx")!.async("string")).toBe(component_code)
    const record = JSON.parse(await archive.file("datasheets/tps63001drcr/datasheet.json")!.async("string"))
    expect(record.pin_attributes.pin1.shouldHaveDecouplingCapacitor).toBe(true)
    expect(record.pin_attributes.pin5.requiresPower).toBe(true)
    expect(JSON.parse(await archive.file("datasheets/tps63001drcr/pins.json")!.async("string"))).toHaveLength(
      11,
    )
    expect(
      await archive.file("datasheets/tps63001drcr/sources/component-evidence.json")!.async("string"),
    ).toContain(quote)
    const previous_circuit = componentCircuitJson(evidence)
    for (const port of previous_circuit) {
      if (port.type === "source_port") delete port.should_have_decoupling_capacitor
    }
    store.updateJob("capacitor_download", { circuit_json: previous_circuit })
    const retry = await createJobDownloadPackage({
      file_kind: "component_tsx",
      job: store.getJob("capacitor_download")!,
      job_dir: workspace,
    })
    const retry_archive = await JSZip.loadAsync(retry!.artifact_bytes)
    expect(await retry_archive.file("index.circuit.tsx")!.async("string")).toBe(component_code)
    expect(retry_archive.file("datasheets/tps63001drcr/datasheet.json")).toBeNull()
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})
