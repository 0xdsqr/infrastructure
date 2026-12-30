// Mistakes in config.ts that Vault itself would accept.
import { isIP } from "node:net"

import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

import { indigo, issuers, raftSnapshot } from "./config.ts"
import { policies, roles } from "./resources.ts"
import { secretPaths } from "./secret-paths.ts"

class InvalidConfig extends Data.TaggedError("InvalidConfig")<{ readonly message: string }> {}

const isHostname = (name: string) =>
  name.length <= 253 &&
  /^([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d]([a-z\d-]*[a-z\d])?$/.test(name)

// One machine at a time: no ranges.
const isOneAddress = (cidr: string) => {
  const [address = "", bits] = cidr.split("/")
  return bits === { 0: undefined, 4: "32", 6: "128" }[isIP(address)] && isIP(address) !== 0
}

const isExactName = (name: string) => /^[a-z\d][a-z\d-]*$/.test(name)

const isExactPath = (path: string) =>
  path.split("/").every((part) => /^[\w.-]+$/.test(part) && !/^\.+$/.test(part))

const repeated = (values: ReadonlyArray<string>) =>
  values.filter((value, index) => values.indexOf(value) !== index)

const problems = () => {
  const found: Array<string> = []
  const check = (ok: boolean, problem: string) => {
    if (!ok) found.push(problem)
  }

  for (const [id, { appRole, domains, ownCa, serviceAccount, wildcard }] of Object.entries(
    issuers,
  )) {
    check(domains.length > 0, `${id}: no domains`)
    for (const domain of domains) {
      const name = wildcard ? domain.replace(/^\*\./, "") : domain
      check(isHostname(name), `${id}: ${domain} is not an exact lowercase hostname`)
    }
    check(
      (appRole === undefined) !== (serviceAccount === undefined),
      `${id}: needs either an appRole or a serviceAccount`,
    )
    check(
      ownCa === undefined || (ownCa.ttlHours > 30 * 24 && ownCa.ttlHours <= 5 * 365 * 24),
      `${id}: a CA must outlive its certificates, and last 5 years at most`,
    )
  }

  const appRoles = [raftSnapshot, ...Object.values(issuers).flatMap((it) => it.appRole ?? [])]
  for (const { addresses, name } of appRoles) {
    check(addresses.length > 0, `${name}: no addresses`)
    for (const address of addresses) {
      check(isOneAddress(address), `${name}: ${address} is not a single address`)
    }
  }

  const accounts = [
    { name: indigo.externalSecrets.serviceAccount, namespace: indigo.externalSecrets.namespace },
    ...Object.values(issuers).flatMap((it) => it.serviceAccount ?? []),
  ]
  for (const { name, namespace } of accounts) {
    check(
      isExactName(name) && isExactName(namespace),
      `${namespace}/${name}: is not one exact service account`,
    )
  }

  const paths = Object.values(secretPaths).map(({ path }) => path)
  for (const path of paths) check(isExactPath(path), `${path}: is not an exact path`)

  // Two entries with the same name would keep overwriting each other.
  for (const name of repeated([
    ...paths,
    ...Object.values(policies).map((policy) => policy.name),
    ...Object.values(roles).map((role) => role.path),
  ])) {
    found.push(`${name}: declared twice`)
  }
  return found
}

export const validate = Effect.suspend(() => {
  const found = problems()
  return found.length === 0
    ? Effect.void
    : new InvalidConfig({ message: `infra/vault/config.ts:\n  ${found.join("\n  ")}` })
})
