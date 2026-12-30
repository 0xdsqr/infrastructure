import * as Provider from "alchemy/Provider"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"

import { Proxmox } from "./client.ts"
import { VirtualMachine, VirtualMachineProvider } from "./virtual-machine.ts"

export { Proxmox, VirtualMachine }
export {
  findChanges,
  findExtraDevices,
  findExtraOptions,
  type VirtualMachineProps,
} from "./settings.ts"

export class Providers extends Provider.ProviderCollection<Providers>()("Proxmox") {}

export const providers = () =>
  Layer.effect(Providers, Provider.collection([VirtualMachine])).pipe(
    Layer.provide(VirtualMachineProvider()),
    Layer.provideMerge(Proxmox.layer),
    Layer.provideMerge(FetchHttpClient.layer),
  )
