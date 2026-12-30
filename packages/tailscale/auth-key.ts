import { isDeepStrictEqual } from "node:util"

import { Resource } from "alchemy"
import { isResolved } from "alchemy/Diff"
import * as Provider from "alchemy/Provider"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"

import { Tailscale, type AuthKeySpec } from "./client.ts"
import type { Providers } from "./index.ts"

/**
 * A key that enrolls new devices. Tailscale shows it once, when it is created, so
 * the copy in Alchemy's state (encrypted) is the only one. A key cannot be edited:
 * any change, expiry or revocation makes the next deploy replace it.
 */
export type AuthKey = Resource<
  "Tailscale.AuthKey",
  AuthKeySpec,
  { readonly keyId: string; readonly key: Redacted.Redacted; readonly expires: string },
  never,
  Providers
>

export const AuthKey = Resource<AuthKey>("Tailscale.AuthKey")

export const AuthKeyProvider = () =>
  Provider.succeed(AuthKey, {
    list: () => Effect.succeed([]),
    diff: Effect.fn(function* ({ news, olds, output }) {
      if (!isResolved(news) || output === undefined) return undefined
      const { getUsableKey } = yield* Tailscale
      const usable = yield* getUsableKey(output.keyId)
      return usable === undefined || !isDeepStrictEqual(news, olds)
        ? ({ action: "replace" } as const)
        : undefined
    }),
    reconcile: Effect.fn(function* ({ news, output }) {
      const tailscale = yield* Tailscale
      if (output !== undefined && (yield* tailscale.getUsableKey(output.keyId)) !== undefined) {
        return output
      }
      const { expires, id, key } = yield* tailscale.createKey(news)
      return { keyId: id, key: Redacted.make(key), expires }
    }),
    delete: Effect.fn(function* ({ output }) {
      const tailscale = yield* Tailscale
      if ((yield* tailscale.getUsableKey(output.keyId)) !== undefined) {
        yield* tailscale.deleteKey(output.keyId)
      }
    }),
  })
