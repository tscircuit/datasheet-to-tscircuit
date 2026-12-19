import { expect, test } from "bun:test"
import { getPadAgreementErrors } from "@/server/component-evidence/get-pad-agreement-errors"
import type { EvidencePad } from "@/server/component-evidence/types"
import type { ExpectedFootprintPad } from "@/server/job-artifact-validator"

const source = {
  page: 1,
  figure: "Recommended land pattern",
  method: "pdf_visual" as const,
  confidence: "high" as const,
  image: "visual-reference/land-pattern.png",
  render_dpi: 200 as const,
}

test("getPadAgreementErrors finds valid within-tolerance matching regardless of pad order", () => {
  // E0 (x=0.000) is closer to P0 (x=0.007, d=0.007) than P1 (x=-0.009, d=0.009),
  // but pairing E0->P0 leaves E1 (x=0.016) with P1 (d=0.025 > 0.01).
  // The unique valid matching is E0<->P1 (d=0.009) and E1<->P0 (d=0.009).
  const evidence_pads: EvidencePad[] = [
    { pin: "GND", kind: "smt", x: 0.0, y: 0, width: 1.0, height: 1.0, sources: [source] },
    { pin: "GND", kind: "smt", x: 0.016, y: 0, width: 1.0, height: 1.0, sources: [source] },
  ]
  const plan_pads: ExpectedFootprintPad[] = [
    { pin: "GND", kind: "smt", x: 0.007, y: 0, width: 1.0, height: 1.0 },
    { pin: "GND", kind: "smt", x: -0.009, y: 0, width: 1.0, height: 1.0 },
  ]

  expect(
    getPadAgreementErrors({
      evidence_pads,
      plan_pads,
      tolerance_mm: 0.01,
    }),
  ).toEqual([])
})

test("getPadAgreementErrors considers hole dimensions when matching plated_hole pads", () => {
  // Two unassigned mechanical plated holes with slightly offset centers and distinct hole sizes.
  // Ignoring hole dimensions in distance causes greedy matching to swap them and fail hole checks.
  const evidence_pads: EvidencePad[] = [
    {
      pin: null,
      kind: "plated_hole",
      x: 0.0,
      y: 0,
      width: 2.0,
      height: 2.0,
      hole_width: 0.8,
      hole_height: 0.8,
      sources: [source],
    },
    {
      pin: null,
      kind: "plated_hole",
      x: 0.004,
      y: 0,
      width: 2.0,
      height: 2.0,
      hole_width: 1.2,
      hole_height: 1.2,
      sources: [source],
    },
  ]
  const plan_pads: ExpectedFootprintPad[] = [
    {
      pin: null,
      kind: "plated_hole",
      x: 0.001,
      y: 0,
      width: 2.0,
      height: 2.0,
      hole_width: 1.2,
      hole_height: 1.2,
    },
    {
      pin: null,
      kind: "plated_hole",
      x: -0.005,
      y: 0,
      width: 2.0,
      height: 2.0,
      hole_width: 0.8,
      hole_height: 0.8,
    },
  ]

  expect(
    getPadAgreementErrors({
      evidence_pads,
      plan_pads,
      tolerance_mm: 0.01,
    }),
  ).toEqual([])
})

test("getPadAgreementErrors still reports specific field mismatches when no valid matching exists", () => {
  const evidence_pads: EvidencePad[] = [
    { pin: "1", kind: "smt", x: 0, y: 0, width: 1, height: 1, sources: [source] },
    { pin: "1", kind: "smt", x: 2, y: 0, width: 1, height: 1, sources: [source] },
  ]
  const plan_pads: ExpectedFootprintPad[] = [
    { pin: "1", kind: "smt", x: 0, y: 0, width: 1, height: 1 },
    { pin: "1", kind: "smt", x: 2.25, y: 0, width: 1, height: 1 },
  ]

  const errors = getPadAgreementErrors({
    evidence_pads,
    plan_pads,
    tolerance_mm: 0.01,
  })
  expect(errors).toEqual(["pin 1 x differs: evidence 2 mm, comparison 2.25 mm"])
})
