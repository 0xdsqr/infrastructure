{ pkgs }:
let
  nodeModules = pkgs.callPackage ./node-modules.nix { };
  cluster = pkgs.callPackage ./cluster.nix { inherit nodeModules; };
  gitops = pkgs.callPackage ./gitops.nix { inherit nodeModules; };
  securityAudit = pkgs.callPackage ./security-audit.nix { };
in
{
  inherit
    cluster
    gitops
    nodeModules
    securityAudit
    ;
  gitopsCheck = gitops;
  gitopsRender = gitops;
}
