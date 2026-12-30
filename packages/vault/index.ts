import * as Provider from "alchemy/Provider"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"

import { auditDevice, AuditDevice, AuditDeviceProvider } from "./audit-device.ts"
import { Vault } from "./client.ts"
import { configuration, Configuration, ConfigurationProvider } from "./configuration.ts"
import { mount, Mount, MountProvider } from "./mount.ts"
import { policy, Policy, PolicyProvider } from "./policy.ts"
import { role, Role, RoleProvider } from "./role.ts"
import { rootCertificate, RootCertificate, RootCertificateProvider } from "./root-certificate.ts"
import { Secret, SecretProvider } from "./secret.ts"

export { AuditDevice, Configuration, Mount, Policy, Role, RootCertificate, Secret, Vault }
// How each is read and compared, for scripts that run without Alchemy.
export { auditDevice, configuration, mount, policy, role, rootCertificate }

export class Providers extends Provider.ProviderCollection<Providers>()("Vault") {}

export const providers = () =>
  Layer.effect(
    Providers,
    Provider.collection([AuditDevice, Configuration, Mount, Policy, Role, RootCertificate, Secret]),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        AuditDeviceProvider(),
        ConfigurationProvider(),
        MountProvider(),
        PolicyProvider(),
        RoleProvider(),
        RootCertificateProvider(),
        SecretProvider(),
      ),
    ),
    Layer.provideMerge(Vault.layer),
    Layer.provideMerge(FetchHttpClient.layer),
  )
