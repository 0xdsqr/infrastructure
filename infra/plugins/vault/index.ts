import * as Provider from "alchemy/Provider"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"

import { AuditDevice, AuditDeviceProvider } from "./audit-device.ts"
import { Vault } from "./client.ts"
import { Configuration, ConfigurationProvider } from "./configuration.ts"
import { Mount, MountProvider } from "./mount.ts"
import { Policy, PolicyProvider } from "./policy.ts"
import { Role, RoleProvider } from "./role.ts"
import { RootCertificate, RootCertificateProvider } from "./root-certificate.ts"
import { Secret, SecretProvider } from "./secret.ts"

export { AuditDevice, Configuration, Mount, Policy, Role, RootCertificate, Secret, Vault }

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
