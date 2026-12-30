import { isDeepStrictEqual } from "node:util"

import { Resource } from "alchemy"
import * as Effect from "effect/Effect"

import { ApiError } from "#packages/core"
import { settingProvider } from "#packages/core"
import { Tailscale } from "./client.ts"
import type { Providers } from "./index.ts"

/** The access policy of the whole tailnet. */
export type Policy = Resource<
  "Tailscale.Policy",
  { readonly policy: Readonly<Record<string, unknown>> },
  { readonly policy: unknown; readonly etag: string | undefined },
  never,
  Providers
>

export const Policy = Resource<Policy>("Tailscale.Policy")

export const PolicyProvider = () =>
  settingProvider(Policy, {
    read: () => Tailscale.use(({ getPolicy }) => getPolicy),
    differences: ({ policy }, live) =>
      isDeepStrictEqual(policy, live.policy) ? [] : ["the live policy is not the one in config.ts"],
    write: Effect.fn("Policy.write")(function* ({ policy }, live) {
      const tailscale = yield* Tailscale
      if (live?.etag === undefined) {
        return yield* new ApiError({
          message: "Tailscale sent no ETag, so another edit could be lost. Nothing was written.",
        })
      }
      yield* tailscale.validatePolicy(policy)
      yield* tailscale.setPolicy(policy, live.etag)
    }),
  })
