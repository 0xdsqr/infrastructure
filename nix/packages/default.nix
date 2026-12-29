{ pkgs }:
{
  nodeModules = pkgs.callPackage ./node-modules.nix { };
  securityAudit = pkgs.callPackage ./security-audit.nix { };
}
