import type { ComponentFootprintCatalog, PinEvidence } from "../component-evidence"

type PhysicalPinKey = `pin${string}`
interface DatasheetPinAttributes {
  requiresPower?: true
  providesPower?: true
  requiresGround?: true
  isInput?: true
  isOutput?: true
  isBidirectional?: true
  isPassive?: true
  canUseOpenDrain?: true
  doNotConnect?: true
  shouldHaveDecouplingCapacitor?: true
}

function datasheetPinAttributes(pin: PinEvidence): DatasheetPinAttributes {
  return {
    ...(pin.role === "power_input" ? { requiresPower: true } : {}),
    ...(pin.role === "power_output" ? { providesPower: true } : {}),
    ...(pin.role === "ground" ? { requiresGround: true } : {}),
    ...(pin.role === "input" || pin.role === "power_input" ? { isInput: true } : {}),
    ...(pin.role === "output" || pin.role === "power_output" ? { isOutput: true } : {}),
    ...(pin.role === "bidirectional" ? { isBidirectional: true } : {}),
    ...(pin.role === "passive" ? { isPassive: true } : {}),
    ...(pin.electrical_attributes?.open_drain ? { canUseOpenDrain: true } : {}),
    ...(pin.role === "no_connect" ? { doNotConnect: true } : {}),
    ...(pin.electrical_attributes?.should_have_decoupling_capacitor
      ? { shouldHaveDecouplingCapacitor: true }
      : {}),
  }
}

function datasheetSlug(part_number: string): string {
  return part_number
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** Metadata-only records use the catalog's physical pin identities, not rendered numeric aliases. */
export function createComponentDatasheetRecords(input: {
  catalog: ComponentFootprintCatalog
  source_pdf_sha256: string
}): Array<{ path: string; content: string }> {
  const files: Array<{ path: string; content: string }> = []
  const slugs = input.catalog.footprints.map((footprint) =>
    datasheetSlug(
      footprint.component_evidence.ordering_code?.value ?? footprint.component_evidence.part_number.value,
    ),
  )
  for (const footprint of input.catalog.footprints) {
    const evidence = footprint.component_evidence
    const manufacturer_part_number = evidence.ordering_code?.value ?? evidence.part_number.value
    const slug = datasheetSlug(manufacturer_part_number)
    // Shared families and colliding path identities must not overwrite a package's pin facts.
    if (!slug || slugs.filter((candidate) => candidate === slug).length !== 1) continue
    const directory = `datasheets/${slug}`
    const pin_attributes: Partial<Record<PhysicalPinKey, DatasheetPinAttributes>> = {}
    for (const pin of evidence.pinout.pins) pin_attributes[`pin${pin.number}`] = datasheetPinAttributes(pin)
    const datasheet = {
      chip_name: manufacturer_part_number,
      manufacturer_part_number,
      datasheet_pdf_urls: [],
      ai_description: "",
      pin_attributes,
    }
    const pins = evidence.pinout.pins.map((pin) => ({
      pin_number: pin.number,
      name: pin.labels,
      description: pin.description ?? pin.labels.join(" / "),
      capabilities: [],
    }))
    files.push(
      { path: `${directory}/datasheet.json`, content: `${JSON.stringify(datasheet, null, 2)}\n` },
      { path: `${directory}/pins.json`, content: `${JSON.stringify(pins, null, 2)}\n` },
      {
        path: `${directory}/sources/component-evidence.json`,
        content: `${JSON.stringify(evidence, null, 2)}\n`,
      },
      {
        path: `${directory}/sources/README.md`,
        content: `# ${manufacturer_part_number}\n\nSource PDF SHA-256: ${input.source_pdf_sha256}\n\nPhysical package: ${evidence.package.name.value}. Pin facts and page citations are retained in component-evidence.json. Capacitor claims quote the source PDF; omitted attributes remain unknown. No capacitor sizing or application configuration is inferred.\n\nThis is a metadata-only record for the existing datasheet-database workflow. Add the original manufacturer PDF URL to datasheet.json, review the cited evidence, then run bun run validate and bun run sync ${slug} --dry-run in that repository. No API publication or readback verification is claimed by this export.\n`,
      },
    )
  }
  return files
}
