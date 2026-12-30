// The tailnet: its access policy, the Indigo nodes' tags, and the keys that enroll
// new servers.
//
// Unlike the other stacks, this one's plan does check the live policy and tags.
import * as Alchemy from "alchemy"
import { protect } from "alchemy/RemovalPolicy"
import * as Effect from "effect/Effect"

import * as Tailscale from "#packages/tailscale"
import { state } from "../state.ts"
import { authKeys, deviceTags, policy } from "./config.ts"

const settings = Effect.gen(function* () {
  yield* Tailscale.Policy("tailnet-policy", { policy })
  for (const [id, props] of Object.entries(deviceTags)) yield* Tailscale.DeviceTags(id, props)
})

const program = Effect.gen(function* () {
  // Refuse to drop the policy or a device's tags.
  yield* settings.pipe(protect())

  // Not protected: keys expire, and are then replaced by the next deploy.
  for (const [id, props] of Object.entries(authKeys)) yield* Tailscale.AuthKey(id, props)
})

export default Alchemy.Stack("tailscale", { providers: Tailscale.providers(), state }, program)
