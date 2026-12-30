// Vault's mounts, policies, logins and certificate roles. Once this stack has been
// deployed, do not run the Pulumi `vault` stack on master: whichever tool ran last
// would win.
//
// The plan checks the live settings and prints what it would change. Not managed
// here: the AppRole login method, the shared CA `pki_int`, AppRole secret IDs,
// and every secret but the one below.
//
// Rebuilding an empty Vault takes two deploys: logins need their mount to be ready.
import { Tunnel } from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import { protect } from "alchemy/RemovalPolicy"
import * as Effect from "effect/Effect"

import * as Vault from "../plugins/vault/index.ts"
import { state } from "../state.ts"
import { kv } from "./config.ts"
import {
  auditDevices,
  configurations,
  mounts,
  policies,
  roles,
  rootCertificates,
} from "./resources.ts"
import { secretPaths } from "./secret-paths.ts"
import { validate } from "./validate.ts"

const program = Effect.gen(function* () {
  yield* Effect.orDie(validate)

  for (const [id, props] of Object.entries(mounts)) yield* Vault.Mount(id, props)
  for (const [id, props] of Object.entries(auditDevices)) yield* Vault.AuditDevice(id, props)
  for (const [id, props] of Object.entries(configurations)) yield* Vault.Configuration(id, props)
  for (const [id, props] of Object.entries(rootCertificates)) {
    yield* Vault.RootCertificate(id, props)
  }
  for (const [id, props] of Object.entries(policies)) yield* Vault.Policy(id, props)
  for (const [id, props] of Object.entries(roles)) yield* Vault.Role(id, props)

  // Read from the state of the Cloudflare stack, which has to be deployed first.
  const tunnel = yield* Tunnel.Tunnel.ref("indigo-tunnel", { stack: "cloudflare-edge" })
  yield* Vault.Secret("indigo-cloudflare-tunnel-token", {
    mount: kv.path,
    path: secretPaths.indigoCloudflareTunnel.path,
    fields: { token: tunnel.token },
  })
})

export default Alchemy.Stack(
  "vault",
  { providers: Vault.providers(), state },
  // Refuse any plan that would replace or delete something in Vault.
  program.pipe(protect()),
)
