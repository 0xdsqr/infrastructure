{
  packages,
  pkgs,
  treefmtCheck,
}:
{
  format = treefmtCheck;
  quality = pkgs.callPackage ./quality.nix { inherit (packages) nodeModules; };
  source-policy = pkgs.callPackage ./source-policy.nix { };
  workflows = pkgs.callPackage ./workflows.nix { };
}
