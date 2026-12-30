// A provider for settings: values that live on something else, such as a server's
// reverse DNS or a tailnet's policy. They are read and written, never created or
// deleted.
//
// The plan reads the live value, so unlike most resources it notices changes made
// outside Alchemy.
import { Unowned } from "alchemy/AdoptPolicy"
import { isResolved } from "alchemy/Diff"
import * as Provider from "alchemy/Provider"
import type { ResourceClass, ResourceLike } from "alchemy/Resource"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

export class SettingNotApplied extends Data.TaggedError("SettingNotApplied")<{
  readonly message: string
}> {}

export const settingProvider = <R extends ResourceLike, ReadReq, WriteReq>(
  resource: ResourceClass<R>,
  setting: {
    /** The live value, or `undefined` if what it belongs to does not exist. */
    readonly read: (
      props: R["Props"],
    ) => Effect.Effect<R["Attributes"] | undefined, Provider.ProviderError, ReadReq>
    readonly matches: (props: R["Props"], live: R["Attributes"]) => boolean
    readonly write: (
      props: R["Props"],
      live: R["Attributes"] | undefined,
    ) => Effect.Effect<unknown, Provider.ProviderError, WriteReq>
  },
) =>
  Provider.succeed(resource, {
    nuke: { singleton: true },
    list: () => Effect.succeed([]),
    // Taking over a setting that already matches is safe. One that differs would
    // be overwritten, so Alchemy asks for --adopt.
    read: Effect.fn(function* ({ olds, output }) {
      const live = yield* setting.read(olds)
      if (live === undefined) return undefined
      return output === undefined && !setting.matches(olds, live) ? Unowned(live) : live
    }),
    diff: Effect.fn(function* ({ news }) {
      if (!isResolved(news)) return undefined
      const live = yield* setting.read(news)
      return live !== undefined && setting.matches(news, live)
        ? undefined
        : ({ action: "update" } as const)
    }),
    reconcile: Effect.fn(function* ({ fqn, news }) {
      const before = yield* setting.read(news)
      if (before !== undefined && setting.matches(news, before)) return before
      yield* setting.write(news, before)
      const after = yield* setting.read(news)
      if (after === undefined || !setting.matches(news, after)) {
        return yield* new SettingNotApplied({
          message: `${fqn} was written, but the live value still differs.`,
        })
      }
      return after
    }),
    // Dropping a setting from the code leaves the live value alone.
    delete: () => Effect.void,
  })
