import { parseComponentFootprintCatalog, type ComponentFootprintCatalog } from "./component-footprint-catalog"

export interface DecouplingRequirement {
  footprint_id: string
  pin_number: string
  source_page: number
  quote: string
}

function isRecord(artifact: unknown): artifact is Record<string, unknown> {
  return typeof artifact === "object" && artifact !== null && !Array.isArray(artifact)
}

/** Accept only cited, package-specific supply-pin facts; never application settings. */
export function parseDecouplingRequirements(
  artifact: unknown,
  catalog: ComponentFootprintCatalog,
): DecouplingRequirement[] {
  if (!isRecord(artifact) || artifact.version !== 1 || !Array.isArray(artifact.requirements)) {
    throw new Error("decoupling-requirements.json must contain version 1 and a requirements array")
  }
  if (Object.keys(artifact).some((key) => !["version", "requirements"].includes(key))) {
    throw new Error("Decoupling requirements contain unsupported fields")
  }
  const seen = new Set<string>()
  return artifact.requirements.map((requirement): DecouplingRequirement => {
    if (
      !isRecord(requirement) ||
      Object.keys(requirement).some(
        (key) => !["footprint_id", "pin_number", "source_page", "quote"].includes(key),
      ) ||
      typeof requirement.footprint_id !== "string" ||
      typeof requirement.pin_number !== "string" ||
      typeof requirement.source_page !== "number" ||
      !Number.isInteger(requirement.source_page) ||
      requirement.source_page < 1 ||
      typeof requirement.quote !== "string" ||
      requirement.quote.trim().length < 20
    ) {
      throw new Error(
        "Each decoupling requirement needs a footprint_id, physical pin_number, positive source_page and a verbatim quote of at least 20 characters",
      )
    }
    const footprint = catalog.footprints.find((entry) => entry.footprint_id === requirement.footprint_id)
    const pin = footprint?.component_evidence.pinout.pins.find(
      (entry) => entry.number === requirement.pin_number,
    )
    if (!pin || !["power_input", "power_output"].includes(pin.role)) {
      throw new Error(
        `${requirement.footprint_id} pin ${requirement.pin_number} is not a known physical supply pin`,
      )
    }
    const identity = `${requirement.footprint_id}:${requirement.pin_number}`
    if (seen.has(identity)) throw new Error(`Duplicate decoupling requirement for ${identity}`)
    seen.add(identity)
    return {
      footprint_id: requirement.footprint_id,
      pin_number: requirement.pin_number,
      source_page: requirement.source_page,
      quote: requirement.quote.trim(),
    }
  })
}

/** Only this focused pass may add capacitor intent to newly extracted evidence. */
export function applyDecouplingRequirements(
  catalog: ComponentFootprintCatalog,
  requirements: readonly DecouplingRequirement[],
): ComponentFootprintCatalog {
  return parseComponentFootprintCatalog({
    ...catalog,
    footprints: catalog.footprints.map((footprint) => ({
      ...footprint,
      component_evidence: {
        ...footprint.component_evidence,
        pinout: {
          pins: footprint.component_evidence.pinout.pins.map((pin) => {
            const requirement = requirements.find(
              (entry) => entry.footprint_id === footprint.footprint_id && entry.pin_number === pin.number,
            )
            const electrical_attributes = {
              ...(pin.electrical_attributes?.open_drain === undefined
                ? {}
                : { open_drain: pin.electrical_attributes.open_drain }),
              ...(requirement ? { should_have_decoupling_capacitor: true } : {}),
            }
            return {
              ...pin,
              electrical_attributes: Object.keys(electrical_attributes).length
                ? electrical_attributes
                : undefined,
              sources: [
                ...pin.sources,
                ...(requirement
                  ? [
                      {
                        page: requirement.source_page,
                        method: "pdf_text",
                        confidence: "high",
                        note: requirement.quote,
                      },
                    ]
                  : []),
              ],
            }
          }),
        },
      },
    })),
  })
}
