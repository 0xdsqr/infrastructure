export type { ResolvedVmSpec, VmDefaults, VmInventory, VmSpec } from "./proxmox/index.ts"
export {
  decodeVmDefaults,
  decodeVmInventory,
  resolveVmSpec,
  serverTags,
  tags,
  VmDefaultsSchema,
  VmInventorySchema,
  VmSpecSchema,
  vmResourceName,
} from "./proxmox/index.ts"
