import { Resource } from "alchemy"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"

import { ApiError } from "#packages/core"
import { settingProvider, type Setting } from "#packages/core"
import { Vault } from "./client.ts"
import type { Providers } from "./index.ts"

type Fields = Readonly<Record<string, Redacted.Redacted>>

type Props = {
  /** A KV version 2 mount. */
  readonly mount: string
  readonly path: string
  readonly fields: Fields
}

/** A secret that comes from another resource. A change adds a version. */
export type Secret = Resource<
  "Vault.Secret",
  Props,
  { readonly version: number; readonly fields: Fields },
  never,
  Providers
>

export const Secret = Resource<Secret>("Vault.Secret")

const Live = Schema.Struct({
  data: Schema.Record(Schema.String, Schema.String),
  metadata: Schema.Struct({ version: Schema.Finite }),
})

const path = ({ mount, path: name }: Pick<Props, "mount" | "path">) => `${mount}/data/${name}`

export const secret: Setting<Props, Secret["Attributes"], Vault, Vault> = {
  read: Effect.fn("Secret.read")(function* (props) {
    const live = yield* Vault.use(({ read }) => read(path(props)))
    if (live === undefined) return undefined
    const { data, metadata } = yield* Schema.decodeUnknownEffect(Live)(live).pipe(
      Effect.mapError(
        () => new ApiError({ message: `Vault secret ${props.path}: unexpected response` }),
      ),
    )
    const fields = Object.entries(data).map(([key, value]) => [key, Redacted.make(value)] as const)
    return { version: metadata.version, fields: Object.fromEntries(fields) }
  }),
  // Names only: these lines are printed.
  differences: ({ fields }, live) =>
    [...new Set([...Object.keys(fields), ...Object.keys(live.fields)])].flatMap((key) => {
      const [declared, current] = [fields[key], live.fields[key]]
      if (declared === undefined) return [`${key}: not declared`]
      if (current === undefined) return [`${key}: missing`]
      return Redacted.value(declared) === Redacted.value(current) ? [] : [`${key}: another value`]
    }),
  write: (props, live) =>
    Vault.use(({ write }) =>
      write(path(props), {
        data: Object.fromEntries(
          Object.entries(props.fields).map(([key, value]) => [key, Redacted.value(value)]),
        ),
        // Refused if someone wrote a new version since this one was read.
        options: live === undefined ? {} : { cas: live.version },
      }),
    ),
  name: path,
}

export const SecretProvider = () => settingProvider(Secret, secret)
