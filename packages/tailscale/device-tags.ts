import { Resource } from "alchemy"
import * as Effect from "effect/Effect"

import { settingProvider } from "#packages/core"
import { Tailscale } from "./client.ts"
import type { Providers } from "./index.ts"

/** The complete set of tags on one device. */
export type DeviceTags = Resource<
  "Tailscale.DeviceTags",
  { readonly deviceId: string; readonly tags: ReadonlyArray<string> },
  { readonly name: string; readonly tags: ReadonlyArray<string> },
  never,
  Providers
>

export const DeviceTags = Resource<DeviceTags>("Tailscale.DeviceTags")

export const DeviceTagsProvider = () =>
  settingProvider(DeviceTags, {
    read: ({ deviceId }) =>
      Tailscale.use(({ getDevice }) => getDevice(deviceId)).pipe(
        Effect.map((device) => device && { name: device.name, tags: device.tags ?? [] }),
      ),
    // Tags have no order.
    differences: ({ tags }, live) =>
      new Set(tags).symmetricDifference(new Set(live.tags)).size === 0
        ? []
        : [`${live.name}: declared ${tags.join(", ")}, live ${live.tags.join(", ") || "none"}`],
    write: ({ deviceId, tags }) =>
      Tailscale.use(({ setDeviceTags }) => setDeviceTags(deviceId, tags)),
  })
