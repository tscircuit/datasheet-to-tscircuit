import type { ComponentFootprintCatalog, EvidenceSource } from "@/server/component-evidence"

export function tps63001Catalog(): ComponentFootprintCatalog {
  const text_source: EvidenceSource = { page: 3, method: "pdf_text", confidence: "high" }
  const land_source: EvidenceSource = {
    page: 24,
    method: "pdf_visual",
    confidence: "high",
    image: "visual-reference/land-pattern.png",
    render_dpi: 200,
  }
  const pins = [
    ["1", "VOUT", "power_output"],
    ["2", "L2", "passive"],
    ["3", "PGND", "ground"],
    ["4", "L1", "passive"],
    ["5", "VIN", "power_input"],
    ["6", "EN", "input"],
    ["7", "PS/SYNC", "input"],
    ["8", "VINA", "power_input"],
    ["9", "GND", "ground"],
    ["10", "FB", "input"],
    ["11", "EP", "ground"],
  ] as const
  return {
    version: 1,
    default_footprint_id: "drc",
    footprints: [
      {
        footprint_id: "drc",
        label: "DRC VSON",
        aliases: [],
        ordering_codes: ["TPS63001DRCR"],
        component_evidence: {
          version: 1,
          status: "resolved",
          part_number: { value: "TPS63001", sources: [text_source] },
          ordering_code: { value: "TPS63001DRCR", sources: [text_source] },
          package: {
            name: { value: "DRC VSON with exposed pad", sources: [text_source] },
            pin_count: { value: 11, sources: [text_source] },
          },
          pinout: {
            pins: pins.map(([number, label, role]) => ({
              number,
              labels: [label],
              role,
              sources: [text_source],
            })),
          },
          footprint: {
            view: "pcb_top",
            units: "mm",
            drawing_orientation: { value: "pcb_top", sources: [land_source] },
            pads: pins.map(([pin], index) => ({
              pin,
              kind: "smt",
              x: index === 10 ? 0 : index < 5 ? -1.4 : 1.4,
              y: index === 10 ? 0 : index < 5 ? index * 0.5 - 1 : (9 - index) * 0.5 - 1,
              width: index === 10 ? 1.65 : 0.6,
              height: index === 10 ? 2.4 : 0.24,
              sources: [land_source],
            })),
          },
          unresolved_ambiguities: [],
        },
      },
    ],
  }
}
