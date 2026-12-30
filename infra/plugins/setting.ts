// A provider for things that are read and written in place, such as a server's
// reverse DNS, a tailnet's policy or a Vault role.
//
// The plan reads the live value, so unlike most resources it notices changes made
// outside Alchemy, and prints them.
import { Unowned } from "alchemy/AdoptPolicy"
import { isResolved } from "alchemy/Diff"
import * as Provider from "alchemy/Provider"
import type { ResourceClass, ResourceLike } from "alchemy/Resource"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

export class SettingError extends Data.TaggedError("SettingError")<{
  readonly message: string
}> {}

export type Setting<
  Props,
  Live,
  ReadReq = never,
  WriteReq = never,
  E extends Provider.ProviderError = Provider.ProviderError,
> = {
  /** The live value, or `undefined` if there is none. */
  readonly read: (props: Props) => Effect.Effect<Live | undefined, E, ReadReq>
  /** What differs from the declaration, one line each. Never include a secret. */
  readonly differences: (props: Props, live: Live) => ReadonlyArray<string>
  readonly write: (props: Props, live: Live | undefined) => Effect.Effect<unknown, E, WriteReq>
  /**
   * Why Alchemy must not write, checked in the plan. `live` is `undefined` when
   * the thing existed before and is now gone.
   */
  readonly refuse?: (props: Props, live: Live | undefined) => string | undefined
  /** A new name means a different thing, so changing it replaces the resource. */
  readonly name?: (props: Props) => string
  /** Without this, dropping the resource from the code leaves the live value alone. */
  readonly delete?: (props: Props) => Effect.Effect<unknown, E, WriteReq>
}

const list = (lines: ReadonlyArray<string>) => lines.map((line) => `  ${line}`).join("\n")

export const settingProvider = <R extends ResourceLike, ReadReq, WriteReq>(
  resource: ResourceClass<R>,
  setting: Setting<R["Props"], R["Attributes"], ReadReq, WriteReq>,
) => {
  const refuse = Effect.fn("setting.refuse")(function* (
    fqn: string,
    props: R["Props"],
    live: R["Attributes"] | undefined,
    differences: ReadonlyArray<string>,
  ) {
    const reason = setting.refuse?.(props, live)
    if (reason !== undefined) {
      return yield* new SettingError({
        message: `${fqn}: ${reason} Nothing was written.\n${list(differences)}`.trimEnd(),
      })
    }
  })

  return Provider.succeed(resource, {
    nuke: { singleton: true },
    list: () => Effect.succeed([]),
    // Taking over a setting that already matches is safe. One that differs would
    // be overwritten, so Alchemy asks for --adopt.
    read: Effect.fn(function* ({ fqn, olds, output }) {
      const live = yield* setting.read(olds)
      if (live === undefined || output !== undefined) return live
      const differences = setting.differences(olds, live)
      if (differences.length === 0) return live
      yield* Effect.logWarning(`${fqn} differs from the live value:\n${list(differences)}`)
      return Unowned(live)
    }),
    diff: Effect.fn(function* ({ fqn, news, olds, output }) {
      if (!isResolved(news)) return undefined
      if (setting.name !== undefined && setting.name(news) !== setting.name(olds)) {
        return { action: "replace" } as const
      }
      const live = yield* setting.read(news)
      const differences = live === undefined ? ["does not exist"] : setting.differences(news, live)
      if (differences.length === 0) return undefined
      if (live !== undefined || output !== undefined) yield* refuse(fqn, news, live, differences)
      yield* Effect.logWarning(`${fqn} will change:\n${list(differences)}`)
      return { action: "update" } as const
    }),
    reconcile: Effect.fn(function* ({ fqn, news, output }) {
      const before = yield* setting.read(news)
      const differences = before === undefined ? [] : setting.differences(news, before)
      if (before !== undefined && differences.length === 0) return before
      if (before !== undefined || output !== undefined) {
        yield* refuse(fqn, news, before, differences)
      }
      yield* setting.write(news, before)
      const after = yield* setting.read(news)
      const left = after === undefined ? ["does not exist"] : setting.differences(news, after)
      if (after === undefined || left.length > 0) {
        return yield* new SettingError({
          message: `${fqn} was written, but still differs:\n${list(left)}`,
        })
      }
      return after
    }),
    delete: ({ olds }) => setting.delete?.(olds) ?? Effect.void,
  })
}
