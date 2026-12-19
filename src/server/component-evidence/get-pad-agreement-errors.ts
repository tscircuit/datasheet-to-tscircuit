import type { ExpectedFootprintPad } from "../job-artifact-validator"
import { EvidencePad } from "./types"

export function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
}

export function normalizePin(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^pin(?=[a-z]*\d+$)/, "")
}

function closeEnough(input: { left: number; right: number; tolerance_mm: number }): boolean {
  return Math.abs(input.left - input.right) <= input.tolerance_mm
}

function getPadDistance(input: { pad: ExpectedFootprintPad; evidence_pad: EvidencePad }): number {
  let distance =
    Math.abs(input.pad.x - input.evidence_pad.x) +
    Math.abs(input.pad.y - input.evidence_pad.y) +
    Math.abs(input.pad.width - input.evidence_pad.width) +
    Math.abs(input.pad.height - input.evidence_pad.height)
  if (input.evidence_pad.kind === "plated_hole" && input.pad.kind === "plated_hole") {
    distance +=
      input.evidence_pad.hole_width !== undefined && input.pad.hole_width !== undefined
        ? Math.abs(input.pad.hole_width - input.evidence_pad.hole_width)
        : input.evidence_pad.hole_width === input.pad.hole_width
          ? 0
          : 1_000_000
    distance +=
      input.evidence_pad.hole_height !== undefined && input.pad.hole_height !== undefined
        ? Math.abs(input.pad.hole_height - input.evidence_pad.hole_height)
        : input.evidence_pad.hole_height === input.pad.hole_height
          ? 0
          : 1_000_000
  }
  return distance
}

function padsShareIdentityBucket(evidence_pad: EvidencePad, plan_pad: ExpectedFootprintPad): boolean {
  return (
    ((plan_pad.pin === null && evidence_pad.pin === null) ||
      (plan_pad.pin !== null &&
        evidence_pad.pin !== null &&
        normalizePin(plan_pad.pin) === normalizePin(evidence_pad.pin))) &&
    plan_pad.kind === evidence_pad.kind
  )
}

function getPadPairErrors(input: {
  evidence_pad: EvidencePad
  plan_pad: ExpectedFootprintPad
  tolerance_mm: number
}): string[] {
  const { evidence_pad, plan_pad, tolerance_mm } = input
  const errors: string[] = []
  const label = evidence_pad.pin === null ? "unassigned mechanical pad" : `pin ${evidence_pad.pin}`
  if (evidence_pad.kind === "plated_hole") {
    if (
      evidence_pad.hole_width === undefined ||
      plan_pad.hole_width === undefined ||
      !closeEnough({ left: evidence_pad.hole_width, right: plan_pad.hole_width, tolerance_mm })
    ) {
      errors.push(`${label} hole width differs between evidence and plan`)
    }
    if (
      evidence_pad.hole_height === undefined ||
      plan_pad.hole_height === undefined ||
      !closeEnough({ left: evidence_pad.hole_height, right: plan_pad.hole_height, tolerance_mm })
    ) {
      errors.push(`${label} hole height differs between evidence and plan`)
    }
  }
  const fields = [
    ["x", evidence_pad.x, plan_pad.x],
    ["y", evidence_pad.y, plan_pad.y],
    ["width", evidence_pad.width, plan_pad.width],
    ["height", evidence_pad.height, plan_pad.height],
  ] as const
  for (const [field, evidence_value, plan_value] of fields) {
    if (!closeEnough({ left: evidence_value, right: plan_value, tolerance_mm })) {
      errors.push(`${label} ${field} differs: evidence ${evidence_value} mm, comparison ${plan_value} mm`)
    }
  }
  return errors
}

export function getPadAgreementErrors(input: {
  evidence_pads: EvidencePad[]
  plan_pads: ExpectedFootprintPad[]
  tolerance_mm: number
}): string[] {
  const { evidence_pads, plan_pads, tolerance_mm } = input
  const errors: string[] = []
  if (evidence_pads.length !== plan_pads.length) {
    errors.push(`evidence has ${evidence_pads.length} pads, but plan has ${plan_pads.length}`)
  }

  // First find a maximum bipartite matching among pads that agree within tolerance
  // so pad array order cannot cause a greedy choice to block another valid match.
  const exact_candidates = evidence_pads.map((evidence_pad) =>
    plan_pads
      .map((plan_pad, plan_index) => ({ plan_pad, plan_index }))
      .filter(
        ({ plan_pad }) =>
          padsShareIdentityBucket(evidence_pad, plan_pad) &&
          getPadPairErrors({ evidence_pad, plan_pad, tolerance_mm }).length === 0,
      )
      .sort(
        (left, right) =>
          getPadDistance({ pad: left.plan_pad, evidence_pad }) -
            getPadDistance({ pad: right.plan_pad, evidence_pad }) || left.plan_index - right.plan_index,
      )
      .map(({ plan_index }) => plan_index),
  )

  const matched_evidence_for_plan = new Array<number>(plan_pads.length).fill(-1)
  const matched_plan_for_evidence = new Array<number>(evidence_pads.length).fill(-1)

  const augment = (evidence_index: number, visited_plans: Set<number>): boolean => {
    for (const plan_index of exact_candidates[evidence_index] ?? []) {
      if (visited_plans.has(plan_index)) continue
      visited_plans.add(plan_index)
      const current_evidence = matched_evidence_for_plan[plan_index]!
      if (current_evidence === -1 || augment(current_evidence, visited_plans)) {
        matched_evidence_for_plan[plan_index] = evidence_index
        matched_plan_for_evidence[evidence_index] = plan_index
        return true
      }
    }
    return false
  }

  for (let evidence_index = 0; evidence_index < evidence_pads.length; evidence_index += 1) {
    augment(evidence_index, new Set())
  }

  const unmatched = new Set<number>()
  for (let plan_index = 0; plan_index < plan_pads.length; plan_index += 1) {
    if (matched_evidence_for_plan[plan_index] === -1) unmatched.add(plan_index)
  }

  for (let evidence_index = 0; evidence_index < evidence_pads.length; evidence_index += 1) {
    if (matched_plan_for_evidence[evidence_index] !== -1) continue
    const evidence_pad = evidence_pads[evidence_index]!
    const candidates = [...unmatched].filter((index) =>
      padsShareIdentityBucket(evidence_pad, plan_pads[index]!),
    )
    candidates.sort(
      (left, right) =>
        getPadDistance({ pad: plan_pads[left]!, evidence_pad }) -
          getPadDistance({ pad: plan_pads[right]!, evidence_pad }) || left - right,
    )
    const selected_index = candidates[0]
    if (selected_index === undefined) {
      errors.push(
        evidence_pad.pin === null
          ? `plan is missing unassigned ${evidence_pad.kind} mechanical pad`
          : `plan is missing ${evidence_pad.kind} pad for pin ${evidence_pad.pin}`,
      )
      continue
    }
    unmatched.delete(selected_index)
    errors.push(
      ...getPadPairErrors({
        evidence_pad,
        plan_pad: plan_pads[selected_index]!,
        tolerance_mm,
      }),
    )
  }
  for (const index of unmatched) {
    const pad = plan_pads[index]!
    errors.push(
      pad.pin === null
        ? `plan has unexpected unassigned ${pad.kind} mechanical pad`
        : `plan has unexpected ${pad.kind} pad for pin ${pad.pin}`,
    )
  }
  return errors
}
