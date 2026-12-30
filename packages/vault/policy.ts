import { Resource } from "alchemy"

import { settingProvider, type Setting } from "#packages/core"
import { Vault } from "./client.ts"
import type { Providers } from "./index.ts"
import { compareValues } from "./values.ts"

type Props = {
  readonly name: string
  /** In Vault's policy language. */
  readonly policy: string
}

export type Policy = Resource<
  "Vault.Policy",
  Props,
  Readonly<Record<string, unknown>>,
  never,
  Providers
>

export const Policy = Resource<Policy>("Vault.Policy")

const path = ({ name }: Props) => `sys/policies/acl/${name}`

export const policy: Setting<Props, Policy["Attributes"], Vault, Vault> = {
  read: (props) => Vault.use(({ read }) => read(path(props))),
  differences: ({ policy: text }, live) => compareValues({ policy: text }, live),
  write: (props) => Vault.use(({ write }) => write(path(props), { policy: props.policy })),
  name: path,
  delete: (props) => Vault.use((vault) => vault.delete(path(props))),
}

export const PolicyProvider = () => settingProvider(Policy, policy)
