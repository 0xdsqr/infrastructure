import { Resource } from "alchemy"
import * as Effect from "effect/Effect"

import { settingProvider, type Setting } from "#packages/core"
import { Vault } from "./client.ts"
import type { Providers } from "./index.ts"
import { compareValues, type Values } from "./values.ts"

type Props = {
  /** Such as `pki/roles/web` or `auth/approle/role/web`. */
  readonly path: string
  /**
   * The complete role. Vault resets some settings that are left out. For a PKI role,
   * `issuer_ref` takes the name of the issuer.
   */
  readonly values: Values
}

/** Who may log in, or which certificates may be issued. */
export type Role = Resource<
  "Vault.Role",
  Props,
  Readonly<Record<string, unknown>>,
  never,
  Providers
>

export const Role = Resource<Role>("Vault.Role")

const read = Effect.fn("Role.read")(function* ({ path, values }: Props) {
  const vault = yield* Vault
  const live = yield* vault.read(path)
  if (live === undefined) return undefined

  // An AppRole's ID has a path of its own.
  if ("role_id" in values) return { ...live, ...(yield* vault.read(`${path}/role-id`)) }

  // A role can point to its issuer by ID.
  const issuer = live["issuer_ref"]
  if (typeof issuer === "string" && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(issuer)) {
    const found = yield* vault.read(`${path.replace(/\/roles\/.*/, "")}/issuer/${issuer}`)
    return { ...live, issuer_ref: found?.["issuer_name"] || issuer }
  }
  return live
})

export const role: Setting<Props, Role["Attributes"], Vault, Vault> = {
  read,
  differences: ({ values }, live) => compareValues(values, live),
  write: Effect.fn("Role.write")(function* ({ path, values: { role_id, ...values } }) {
    const vault = yield* Vault
    yield* vault.write(path, values)
    if (role_id !== undefined) yield* vault.write(`${path}/role-id`, { role_id })
  }),
  name: ({ path }) => path,
  delete: ({ path }) => Vault.use((vault) => vault.delete(path)),
}

export const RoleProvider = () => settingProvider(Role, role)
