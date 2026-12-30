import { Resource } from "alchemy"

import { settingProvider, type Setting } from "#packages/core"
import { Vault } from "./client.ts"
import type { Providers } from "./index.ts"
import { compareValues, type Values } from "./values.ts"

type Props = {
  /** Such as `kv/config` or `auth/kubernetes/config`. */
  readonly path: string
  readonly values: Values
}

/** The settings of a mount. */
export type Configuration = Resource<
  "Vault.Configuration",
  Props,
  Readonly<Record<string, unknown>>,
  never,
  Providers
>

export const Configuration = Resource<Configuration>("Vault.Configuration")

export const configuration: Setting<Props, Configuration["Attributes"], Vault, Vault> = {
  read: ({ path }) => Vault.use(({ read }) => read(path)),
  differences: ({ values }, live) => compareValues(values, live),
  write: ({ path, values }) => Vault.use(({ write }) => write(path, values)),
  name: ({ path }) => path,
}

export const ConfigurationProvider = () => settingProvider(Configuration, configuration)
