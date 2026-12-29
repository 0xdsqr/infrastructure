{
  packages,
  pkgs,
}:
pkgs.runCommand "infrastructure-packaged-apps-check" { } ''
  ${packages.cluster}/bin/cluster --help > cluster-help.log
  grep -F "cluster bootstrap indigo --step argocd" cluster-help.log

  ${packages.gitops}/bin/gitops-render --help > gitops-render-help.log
  grep -F "gitops-render [--repo-root PATH]" gitops-render-help.log

  ${packages.gitops}/bin/gitops-promote --help > gitops-promote-help.log
  grep -F "gitops-promote --app NAME" gitops-promote-help.log

  touch "$out"
''
