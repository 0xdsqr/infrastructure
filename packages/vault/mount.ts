import { Resource } from "alchemy"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { ApiError } from "#packages/core"
import { settingProvider, type Setting } from "#packages/core"
import { Vault } from "./client.ts"
import type { Providers } from "./index.ts"
import { compareValues } from "./values.ts"

type Props = {
  readonly kind: "secrets" | "auth"
  readonly path: string
  readonly type: string
  readonly description: string
  /** The version of a KV mount. */
  readonly version?: "2"
  /** Left out: Vault's own default. */
  readonly defaultLeaseSeconds?: number
  readonly maxLeaseSeconds?: number
}

/**
 * A secrets engine or login method. Everything below it is lost if it goes, so
 * Alchemy never removes one, and never puts an empty one in its place.
 */
export type Mount = Resource<
  "Vault.Mount",
  Props,
  Readonly<Record<string, unknown>>,
  never,
  Providers
>

export const Mount = Resource<Mount>("Vault.Mount")

const Live = Schema.Struct({
  type: Schema.String,
  description: Schema.String,
  options: Schema.NullOr(Schema.Record(Schema.String, Schema.String)),
  config: Schema.Struct({ default_lease_ttl: Schema.Finite, max_lease_ttl: Schema.Finite }),
})

const base = ({ kind }: Props) => (kind === "auth" ? "sys/auth" : "sys/mounts")

const fixed = ({ type, version }: Props) => ({
  type,
  ...(version === undefined ? {} : { version }),
})

export const mount: Setting<Props, Mount["Attributes"], Vault, Vault> = {
  read: Effect.fn("Mount.read")(function* (props) {
    // Asking for one that is missing is an error, so look in the list.
    const mounts = yield* Vault.use(({ read }) => read(base(props)))
    const found = mounts?.[`${props.path}/`]
    if (found === undefined) return undefined
    const { config, description, options, type } = yield* Schema.decodeUnknownEffect(Live)(
      found,
    ).pipe(
      Effect.mapError(
        () => new ApiError({ message: `Vault mount ${props.path}: unexpected response` }),
      ),
    )
    return { type, description, ...options, ...config }
  }),
  differences: (props, live) =>
    compareValues(
      {
        ...fixed(props),
        description: props.description,
        default_lease_ttl: props.defaultLeaseSeconds ?? 0,
        max_lease_ttl: props.maxLeaseSeconds ?? 0,
      },
      live,
    ),
  refuse: (props, live) =>
    live === undefined
      ? "it is gone. A new one would be empty, so restore Vault instead."
      : compareValues(fixed(props), live).length > 0
        ? "the type of a mount cannot be changed."
        : undefined,
  write: (props, live) => {
    const leases = {
      default_lease_ttl: `${props.defaultLeaseSeconds ?? 0}s`,
      max_lease_ttl: `${props.maxLeaseSeconds ?? 0}s`,
    }
    const { description, path, type, version } = props
    return Vault.use(({ write }) =>
      live === undefined
        ? write(`${base(props)}/${path}`, {
            type,
            description,
            config: leases,
            ...(version === undefined ? {} : { options: { version } }),
          })
        : write(`${base(props)}/${path}/tune`, { description, ...leases }),
    )
  },
  name: (props) => `${base(props)}/${props.path}`,
}

export const MountProvider = () => settingProvider(Mount, mount)
