<div align="center">

<h1>infrastructure</h1>

<p align="center">
  <a href="https://github.com/0xdsqr/infrastructure/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/0xdsqr/infrastructure/ci.yml?branch=dev&style=for-the-badge&logo=github&label=check" alt="check"></a>
  <a href="https://github.com/0xdsqr/infrastructure/commits/dev"><img src="https://img.shields.io/github/last-commit/0xdsqr/infrastructure?style=for-the-badge" alt="last commit"></a>
</p>

Declarative DSQR Labs infrastructure, cluster GitOps, and operational tooling.

</div>

## Layout

| Path         | What it holds                                                                             |
| ------------ | ----------------------------------------------------------------------------------------- |
| `infra/`     | What we run: one [Alchemy](https://alchemy.run) stack per folder, with its values.        |
| `packages/`  | Reusable Alchemy resources: `core`, `hetzner`, `proxmox`, `tailscale` and `vault`.        |
| `nix/`       | The dev shell, the checks, and the host scripts.                                          |

Code in `packages/` holds none of our own values and is imported as `#packages/<name>`.

## Use

`direnv allow` opens the dev shell. Copy `.env.example` to `.envrc.local` and fill it in.

```sh
nix flake check         # format, lint, types, workflows and scripts
npm run compare         # read only: the live settings against the code
npm run plan            # read only: what a deploy would change
npm run deploy:<stack>  # backups, cloudflare, hetzner, proxmox, tailscale or vault
```

`compare` and `plan` run every stack; add `:<stack>` for one. `backups` has no `compare`.

Alchemy keeps its state in the `alchemy-state-store` Worker on our Cloudflare account. No stack manages
that Worker, because it has to exist before any stack can run; `npm run state:bootstrap` creates and
updates it.
