import { expect, test } from "bun:test"
import { canonicalJson } from "../src/server/model-workflow/reference-graph-axis-proof/shared"
import {
  normalizeTransientBoundaryPoint,
  validateTransientGraphTiming,
} from "../src/server/modeling/viewer-simulation/timing"
import { scoreObservation } from "../src/server/spice-validation/scoring"
import type { CircuitRecord } from "../src/server/modeling/viewer-simulation/types"
import type { ValidationCase, ValidationObservation } from "../src/server/spice-validation/types"

test("canonicalJson omits undefined object properties and encodes undefined array elements as null", () => {
  const input = { b: 2, a: 1, optional: undefined, list: [1, undefined, 3] }
  const serialized = canonicalJson(input)

  expect(() => JSON.parse(serialized)).not.toThrow()
  expect(serialized).toBe('{"a":1,"b":2,"list":[1,null,3]}')
  expect(canonicalJson(input)).toBe(canonicalJson(JSON.parse(JSON.stringify(input))))
})

test("normalizeTransientBoundaryPoint and validateTransientGraphTiming guard non-positive step_ms", () => {
  const validation_case = {
    id: "case_small_step",
    analysis: { type: "transient", start: 0, step: 1e-13, stop: 1e-11 },
  } as unknown as ValidationCase

  const points = [
    { x: 0, y: 0 },
    { x: 1e-11, y: 5 },
  ]
  expect(
    normalizeTransientBoundaryPoint(validation_case, points, {
      start_time_ms: 0,
      time_per_step: 0,
      end_time_ms: 1e-8,
    } as unknown as CircuitRecord),
  ).toEqual(points)

  const timing_errors = validateTransientGraphTiming({
    validation_case,
    observation_id: "vout",
    graph: {
      start_time_ms: 0,
      time_per_step: 0,
      end_time_ms: 1e-8,
      timestamps_ms: [0, 1e-8],
    } as unknown as CircuitRecord,
  })
  expect(timing_errors).toHaveLength(1)
  expect(timing_errors[0]?.code).toBe("viewer_waveform_timing_mismatch")
})

test("scoreObservation rejects an empty reference curve instead of passing", () => {
  const observation: ValidationObservation = {
    id: "vout_curve",
    requirement_id: "req_1",
    type: "voltage",
    positive: "net.out",
    negative: "gnd",
    unit: "V",
    scale: "linear",
    reference: {
      type: "curve",
      points: [],
      tolerance: 0.1,
    },
  }

  const result = scoreObservation(observation, [
    { x: 0, y: 0 },
    { x: 1, y: 5 },
  ])
  expect(result.passed).toBe(false)
  expect(result.errors[0]?.code).toBe("empty_reference_curve")
})
