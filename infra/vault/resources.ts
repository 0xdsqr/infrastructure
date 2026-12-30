// Turns config.ts into the exact objects that Vault holds, by their names in Alchemy.
import type { ResourceClass } from "alchemy/Resource"

import type { AuditDevice, Configuration, Mount, Policy, Role } from "../plugins/vault/index.ts"
import type { RootCertificate } from "../plugins/vault/index.ts"
import {
  audit,
  indigo,
  issuers,
  kv,
  raftSnapshot,
  sharedCaMount,
  type AppRole,
  type Issuer,
} from "./config.ts"

type All<Class> =
  Class extends ResourceClass<infer R> ? Readonly<Record<string, R["Props"]>> : never

const hour = 3_600
const certificateSeconds = 30 * 24 * hour

const rule = (path: string, ...capabilities: ReadonlyArray<string>) =>
  `path "${path}" {\n  capabilities = [${capabilities.map((name) => `"${name}"`).join(", ")}]\n}`

const everything = ["create", "read", "update", "delete", "list"]

const rename = <A, B>(
  record: Readonly<Record<string, A>>,
  prefix: string,
  make: (value: A) => B | undefined,
) =>
  Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      const made = make(value)
      return made === undefined ? [] : [[`${prefix}${key}`, made] as const]
    }),
  )

const externalSecretsPolicy = (name: string) => `indigo-external-secrets-${name}`
const issuerPolicy = ({ role }: Issuer) =>
  `${role.startsWith("indigo-") ? "dsqr-labs" : "homelab"}-pki-${role}`
const issuerMount = ({ ownCa }: Issuer) => ownCa?.mount ?? sharedCaMount
const ownCaName = "dsqr-root-v1"

export const mounts: All<typeof Mount> = {
  kv: {
    kind: "secrets",
    path: kv.path,
    type: "kv",
    version: "2",
    description: kv.description,
  },
  "kubernetes-auth-backend-indigo": {
    kind: "auth",
    path: indigo.mount,
    type: "kubernetes",
    description: indigo.description,
  },
  ...rename(issuers, "pki-issuer-mount-", ({ ownCa }) =>
    ownCa === undefined
      ? undefined
      : {
          kind: "secrets" as const,
          path: ownCa.mount,
          type: "pki",
          description: ownCa.commonName,
          defaultLeaseSeconds: certificateSeconds,
          maxLeaseSeconds: ownCa.ttlHours * hour,
        },
  ),
}

export const configurations: All<typeof Configuration> = {
  "kv-config": {
    path: `${kv.path}/config`,
    values: { max_versions: kv.maxVersions, cas_required: false, delete_version_after: "0s" },
  },
  "kubernetes-auth-backend-config-indigo": {
    path: `auth/${indigo.mount}/config`,
    values: {
      kubernetes_host: indigo.host,
      kubernetes_ca_cert: indigo.caCertificate,
      // Vault does not run on this cluster, so it has no certificate or token of its own.
      disable_local_ca_jwt: true,
      disable_iss_validation: false,
      use_annotations_as_alias_metadata: false,
    },
  },
}

export const rootCertificates: All<typeof RootCertificate> = rename(
  issuers,
  "pki-issuer-root-",
  ({ ownCa }) =>
    ownCa === undefined
      ? undefined
      : {
          mount: ownCa.mount,
          issuerName: ownCaName,
          commonName: ownCa.commonName,
          ttlHours: ownCa.ttlHours,
        },
)

export const auditDevices: All<typeof AuditDevice> = { audit }

export const policies: All<typeof Policy> = {
  "human-admin-policy": {
    name: "homelab-human-admin",
    policy: [
      rule(`${kv.path}/*`, ...everything, "sudo"),
      rule("sys/mounts", "read", "list"),
      rule("sys/mounts/*", ...everything, "sudo"),
      rule("sys/auth", "read", "list"),
      rule("sys/auth/*", ...everything, "sudo"),
      rule("sys/audit", "read", "list", "sudo"),
      rule("sys/audit/*", ...everything, "sudo"),
      rule("sys/policies/acl", "read", "list"),
      rule("sys/policies/acl/*", ...everything),
      rule("auth/token/create", "create", "update", "sudo"),
      rule("auth/token/lookup", "update"),
      rule("auth/token/lookup-self", "read"),
      rule("auth/token/renew-self", "update"),
      rule("auth/token/revoke-self", "update"),
    ].join("\n\n"),
  },
  "raft-snapshot-policy": {
    name: raftSnapshot.policy,
    policy: rule("sys/storage/raft/snapshot", "read"),
  },
  "external-secrets-token-self-policy-indigo": {
    name: indigo.tokenSelfPolicy,
    policy: [
      rule("auth/token/lookup-self", "read"),
      rule("auth/token/renew-self", "update"),
      rule("auth/token/revoke-self", "update"),
    ].join("\n\n"),
  },
  ...Object.fromEntries(
    Object.entries(indigo.externalSecrets.reads).map(([name, { path }]) => [
      `external-secrets-policy-indigo-${name}`,
      {
        name: externalSecretsPolicy(name),
        policy: [
          rule(`${kv.path}/data/${path}`, "read"),
          rule(`${kv.path}/metadata/${path}`, "read"),
        ].join("\n\n"),
      },
    ]),
  ),
  ...rename(issuers, "pki-issuer-policy-", (issuer) => ({
    name: issuerPolicy(issuer),
    policy: rule(`${issuerMount(issuer)}/issue/${issuer.role}`, "create", "update"),
  })),
}

/** A machine logs in for 15 minutes at a time. */
const appRole = (
  { addresses, name, roleId }: AppRole,
  type: "batch" | "service",
  policy: string,
) => ({
  path: `auth/approle/role/${name}`,
  values: {
    bind_secret_id: true,
    secret_id_bound_cidrs: addresses,
    secret_id_num_uses: 0,
    secret_id_ttl: 0,
    token_bound_cidrs: addresses,
    token_ttl: 900,
    token_max_ttl: 900,
    token_explicit_max_ttl: 900,
    token_no_default_policy: true,
    token_num_uses: 0,
    token_policies: [policy],
    token_type: type,
    ...(roleId === undefined ? {} : { role_id: roleId }),
  },
})

/** A service account logs in for 20 minutes, and for an hour at most. */
const kubernetesRole = (
  role: string,
  { name, namespace }: { readonly name: string; readonly namespace: string },
  tokenPolicies: ReadonlyArray<string>,
) => ({
  path: `auth/${indigo.mount}/role/${role}`,
  values: {
    bound_service_account_names: [name],
    bound_service_account_namespaces: [namespace],
    token_ttl: hour / 3,
    token_max_ttl: hour,
    token_explicit_max_ttl: hour,
    token_no_default_policy: true,
    token_num_uses: 0,
    token_policies: [...tokenPolicies, indigo.tokenSelfPolicy],
    token_type: "service",
  },
})

const certificateRole = (issuer: Issuer) => ({
  path: `${issuerMount(issuer)}/roles/${issuer.role}`,
  values: {
    issuer_ref: issuer.ownCa === undefined ? "default" : ownCaName,
    // These names exactly, and nothing below them.
    allowed_domains: issuer.domains,
    allowed_domains_template: false,
    allowed_uri_sans_template: false,
    allow_any_name: false,
    allow_bare_domains: true,
    allow_glob_domains: false,
    allow_ip_sans: false,
    allow_localhost: false,
    allow_subdomains: false,
    allow_wildcard_certificates: issuer.wildcard ?? false,
    cn_validations: ["hostname"],
    enforce_hostnames: true,
    require_cn: true,
    use_csr_common_name: true,
    use_csr_sans: true,
    // For a server or for a client, never for both.
    server_flag: issuer.purpose !== "client",
    client_flag: issuer.purpose === "client",
    code_signing_flag: false,
    email_protection_flag: false,
    basic_constraints_valid_for_non_ca: false,
    ext_key_usage: [issuer.purpose === "client" ? "ClientAuth" : "ServerAuth"],
    key_usage: ["DigitalSignature", "KeyEncipherment"],
    key_type: "rsa",
    key_bits: 2048,
    ttl: certificateSeconds,
    max_ttl: certificateSeconds,
    not_before_duration: 30,
    generate_lease: issuer.lease ?? false,
    no_store: false,
  },
})

export const roles: All<typeof Role> = {
  "external-secrets-kubernetes-role-indigo": kubernetesRole(
    indigo.externalSecrets.role,
    { name: indigo.externalSecrets.serviceAccount, namespace: indigo.externalSecrets.namespace },
    Object.keys(indigo.externalSecrets.reads).map(externalSecretsPolicy),
  ),
  "raft-snapshot-approle": appRole(raftSnapshot, "service", raftSnapshot.policy),
  ...rename(issuers, "pki-issuer-role-", certificateRole),
  ...rename(
    issuers,
    "pki-issuer-approle-",
    (issuer) => issuer.appRole && appRole(issuer.appRole, "batch", issuerPolicy(issuer)),
  ),
  ...rename(
    issuers,
    "pki-issuer-kubernetes-role-",
    (issuer) =>
      issuer.serviceAccount &&
      kubernetesRole(`${issuer.role}-issuer`, issuer.serviceAccount, [issuerPolicy(issuer)]),
  ),
}
