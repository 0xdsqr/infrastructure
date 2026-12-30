import { isDeepStrictEqual } from "node:util"

/** Settings by the names that Vault uses. */
export type Values = Readonly<Record<string, string | number | boolean | ReadonlyArray<string>>>

// Vault sorts some lists, and drops the /32 or /128 of a single address in others.
const normalize = (value: unknown) =>
  Array.isArray(value)
    ? value
        .map((item) => String(item).replace(/^([\d.]+)\/32$|^([\da-f:]+)\/128$/, "$1$2"))
        .toSorted()
    : typeof value === "string"
      ? value.trimEnd()
      : value

const print = (value: unknown) => {
  const text = value === undefined ? "not set" : JSON.stringify(value)
  return text.length > 200 ? `${text.slice(0, 200)}…` : text
}

export const compareValues = (declared: Values, live: Readonly<Record<string, unknown>>) =>
  Object.entries(declared)
    .filter(([key, value]) => !isDeepStrictEqual(normalize(value), normalize(live[key])))
    .map(([key, value]) => `${key}: declared ${print(value)}, live ${print(live[key])}`)
