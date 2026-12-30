import { Resource } from "alchemy"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { ApiError } from "#packages/core"
import { settingProvider, type Setting } from "#packages/core"
import { Vault } from "./client.ts"
import type { Providers } from "./index.ts"
import { compareValues } from "./values.ts"

type Props = {
  readonly path: string
  readonly type: "file"
  readonly description: string
  readonly options: Readonly<Record<string, string>>
}

/** Where Vault logs every request. */
export type AuditDevice = Resource<
  "Vault.AuditDevice",
  Props,
  { readonly type: string; readonly description: string; readonly options: Props["options"] },
  never,
  Providers
>

export const AuditDevice = Resource<AuditDevice>("Vault.AuditDevice")

const Live = Schema.Struct({
  type: Schema.String,
  description: Schema.String,
  options: Schema.Record(Schema.String, Schema.String),
})

const flatten = ({ description, options, type }: AuditDevice["Attributes"]) => ({
  type,
  description,
  ...Object.fromEntries(Object.entries(options).map(([key, value]) => [`option ${key}`, value])),
})

export const auditDevice: Setting<Props, AuditDevice["Attributes"], Vault, Vault> = {
  read: Effect.fn("AuditDevice.read")(function* ({ path }) {
    const devices = yield* Vault.use(({ read }) => read("sys/audit"))
    const found = devices?.[`${path}/`]
    if (found === undefined) return undefined
    return yield* Schema.decodeUnknownEffect(Live)(found).pipe(
      Effect.mapError(
        () => new ApiError({ message: `Vault audit device ${path}: unexpected response` }),
      ),
    )
  }),
  differences: (props, live) => compareValues(flatten(props), flatten(live)),
  refuse: (_, live) =>
    live === undefined ? undefined : "Vault cannot edit an audit device, only remove and add it.",
  write: ({ path, ...device }) => Vault.use(({ write }) => write(`sys/audit/${path}`, device)),
  name: ({ path }) => path,
}

export const AuditDeviceProvider = () => settingProvider(AuditDevice, auditDevice)
