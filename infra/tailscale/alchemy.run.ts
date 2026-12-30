// The tailnet: its access policy, the Indigo nodes' tags, and the keys that enroll
// new servers. Once this stack has been deployed, do not run the Pulumi `tailscale`
// stack on master: whichever tool ran last would win.
//
// Unlike the other stacks, this one's plan does check the live policy and tags.
import * as Alchemy from "alchemy"
import { protect } from "alchemy/RemovalPolicy"
import * as Effect from "effect/Effect"

import * as Tailscale from "../plugins/tailscale/index.ts"
import { state } from "../state.ts"
import { authKeyDefaults, tailscale, tailscaleAdminUser } from "./config.ts"

const settings = Effect.gen(function* () {
  yield* Tailscale.Policy(tailscale.policyResourceName, {
    policy: tailscale.createPolicy({ adminUser: tailscaleAdminUser }),
  })

  for (const { deviceId, resourceName, tags } of Object.values(tailscale.deviceTagSpecs)) {
    yield* Tailscale.DeviceTags(resourceName, { deviceId, tags })
  }
})

const program = Effect.gen(function* () {
  // Refuse to drop the policy or a device's tags.
  yield* settings.pipe(protect())

  // Not protected: keys expire, and are then replaced by the next deploy.
  for (const { description, resourceName, tags } of Object.values(tailscale.keySpecs)) {
    yield* Tailscale.AuthKey(resourceName, { ...authKeyDefaults, description, tags })
  }
})

export default Alchemy.Stack("tailscale", { providers: Tailscale.providers(), state }, program)
