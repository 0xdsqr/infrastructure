{ pkgs }:
let
  nodeModules = pkgs.callPackage ./node-modules.nix { };
in
{
  inherit nodeModules;
  security-audit = pkgs.callPackage ./security-audit.nix { };
}
// pkgs.callPackages ./gitops-release.nix { inherit nodeModules; }
