<div align="center">

<h1>infrastructure</h1>

<p align="center">
  <a href="https://github.com/0xdsqr/infrastructure/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/0xdsqr/infrastructure/ci.yml?branch=dev&style=for-the-badge&logo=github&label=check" alt="check"></a>
  <a href="https://github.com/0xdsqr/infrastructure/commits/dev"><img src="https://img.shields.io/github/last-commit/0xdsqr/infrastructure?style=for-the-badge" alt="last commit"></a>
</p>

Declarative DSQR Labs infrastructure, cluster GitOps, and operational tooling.

</div>

## Layout

| Path        | What it holds                                                                          |
| ----------- | -------------------------------------------------------------------------------------- |
| `infra/`    | What we run: one [Alchemy](https://alchemy.run) stack per folder, with its values.     |
| `packages/` | Reusable Alchemy resources: `core`, `hetzner`, `proxmox`, `tailscale` and `vault`.     |
| `gitops/`   | What Argo CD deploys to the Indigo cluster, and the commands that release our apps.    |
| `nix/`      | The dev shell, the checks, and the host scripts.                                       |

Code in `packages/` holds none of our own values and is imported as `#packages/<name>`.

## Use

`direnv allow` opens the dev shell. Copy `.env.example` to `.envrc.local` and fill it in.

```sh
nix flake check         # everything CI checks
npm run compare         # read only: the live settings against the code
npm run plan            # read only: what a deploy would change
npm run deploy:<stack>  # backups, cloudflare, hetzner, proxmox, tailscale or vault
```

`compare` and `plan` run every stack; add `:<stack>` for one. `backups` has no `compare`.

Alchemy keeps its state in the `alchemy-state-store` Worker on our Cloudflare account. No stack manages
that Worker, because it has to exist before any stack can run; `npm run state:bootstrap` creates and
updates it.

## GitOps

Argo CD follows the `dev` branch, so a push there deploys. In
[`platform.applicationset.yaml`](gitops/clusters/indigo/applications/platform.applicationset.yaml), a
component with `lifecycle: controller` waits for a manual sync in Argo CD; the others sync by themselves.

Only `gitops/clusters/indigo/bootstrap` is applied by hand. It holds the root Application, which brings in
all the rest:

```sh
npm run plan:gitops     # read only: what a deploy would change
npm run deploy:gitops
```

Both need `KUBECONFIG`, and only work on the Indigo API server.

Applications are released through pull requests in `dsqr-labs/deployments`. Its workflow runs
`gitops-promote` and `gitops-release-pr` from this repo, at a pinned commit. To add an application, list it
in [`gitops/release/config.ts`](gitops/release/config.ts) and give it an ApplicationSet.

### A new cluster

Install Argo CD with the version from `platform.applicationset.yaml`, then hand over to GitOps:

```sh
nix run nixpkgs#kubernetes-helm -- upgrade --install argocd oci://ghcr.io/argoproj/argo-helm/argo-cd \
  --version <version> --namespace argocd --create-namespace --wait \
  --values gitops/components/argocd/base/values-common.yaml \
  --values gitops/components/argocd/overlays/indigo/values-overrides.yaml
npm run deploy:gitops -- --force-conflicts
```

Joining and labelling workers is rare enough that its tool stays at the last commit that had it:

```sh
nix run github:0xdsqr/infrastructure/2978ecea24ac0f2eae31bc3d52b54242fda418ad#cluster -- --help
```

Use only its `join-worker`, `node-pools` and `validate` commands: its `bootstrap` predates this branch.
