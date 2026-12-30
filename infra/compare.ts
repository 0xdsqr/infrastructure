// Shared by the read-only `compare:*` scripts, which check config.ts against the
// live settings. `alchemy plan` does not: it compares config.ts with its own state.
import { isDeepStrictEqual } from "node:util"

import * as Console from "effect/Console"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

export class ComparisonFailed extends Data.TaggedError("ComparisonFailed")<{
  readonly message: string
}> {}

export type Finding = { readonly resource: string; readonly differences: ReadonlyArray<string> }

// APIs return unset values as null, "" or {}; those equal "not declared".
const normalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map((item) => normalize(item) ?? {})
  if (typeof value !== "object" || value === null)
    return value === "" ? undefined : (value ?? undefined)
  const entries = Object.entries(value)
    .map(([key, item]) => [key, normalize(item)] as const)
    .filter(([, item]) => item !== undefined)
  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}

export const difference = (
  field: string,
  declared: unknown,
  live: unknown,
): ReadonlyArray<string> => {
  const [left, right] = [normalize(declared), normalize(live)]
  return isDeepStrictEqual(left, right)
    ? []
    : [`${field}: declared ${JSON.stringify(left)}, live ${JSON.stringify(right)}`]
}

/** Print every finding, and fail (exit 1) if anything differs. */
export const report = Effect.fn("report")(function* (findings: ReadonlyArray<Finding>) {
  for (const { differences, resource } of findings) {
    yield* Console.log(`${differences.length === 0 ? "same     " : "DIFFERENT"}  ${resource}`)
    for (const line of differences) yield* Console.log(`             ${line}`)
  }

  const different = findings.filter(({ differences }) => differences.length > 0).length
  yield* Console.log(`\n${findings.length} compared, ${different} different.`)
  if (different > 0) {
    return yield* new ComparisonFailed({
      message: `${different} resource(s) differ from config.ts.`,
    })
  }
})
