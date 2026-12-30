import * as Provider from "alchemy/Provider"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"

import { AuthKey, AuthKeyProvider } from "./auth-key.ts"
import { Tailscale, type AuthKeySpec } from "./client.ts"
import { DeviceTags, DeviceTagsProvider } from "./device-tags.ts"
import { Policy, PolicyProvider } from "./policy.ts"

export { AuthKey, DeviceTags, Policy, Tailscale, type AuthKeySpec }

export class Providers extends Provider.ProviderCollection<Providers>()("Tailscale") {}

export const providers = () =>
  Layer.effect(Providers, Provider.collection([AuthKey, DeviceTags, Policy])).pipe(
    Layer.provide(Layer.mergeAll(AuthKeyProvider(), DeviceTagsProvider(), PolicyProvider())),
    Layer.provideMerge(Tailscale.layer),
    Layer.provideMerge(FetchHttpClient.layer),
  )
