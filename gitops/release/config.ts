// Where releases come from and where their pins live. Publishing an image never
// adds an application here: that is a reviewed change, together with its
// ApplicationSet in gitops/clusters.
export const deployments = { repository: "dsqr-labs/deployments", branch: "master" }

/** Every application is built and signed by this workflow, on this branch. */
export const source = {
  branch: "master",
  workflow: ".github/workflows/ci.yml",
  artifact: "image-digests",
  platforms: ["linux/amd64", "linux/arm64"],
} as const

export const applications = {
  "dotdev-web": {
    repository: "0xdsqr/dsqr-dotdev",
    image: "ghcr.io/0xdsqr/dotdev-web",
    flakeInput: "dotdev",
  },
  "twt-web": {
    repository: "0xdsqr/tastingswithtay",
    image: "ghcr.io/0xdsqr/tastingswithtay-web",
    flakeInput: "twtWeb",
  },
  "twt-admin": {
    repository: "0xdsqr/tastingswithtay",
    image: "ghcr.io/0xdsqr/tastingswithtay-admin",
    flakeInput: "twtAdmin",
  },
} as const

export type Application = keyof typeof applications

export const paths = (app: Application) => ({
  lock: "flake.lock",
  release: `apps/${app}/environments/production/release.yaml`,
  values: `apps/${app}/environments/production/values.yaml`,
})
