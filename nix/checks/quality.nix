{
  nodeModules,
  pkgs,
}:
import ../lib/workspace-command.nix {
  inherit nodeModules pkgs;
  inherit (pkgs) lib;
  name = "infrastructure-quality";
  command = "npm run check";
}
