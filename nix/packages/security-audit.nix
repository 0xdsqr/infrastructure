{ pkgs }:
pkgs.writeShellApplication {
  name = "security-audit";
  runtimeInputs = [ pkgs.nodejs_26 ];
  text = ''
    exec npm audit --audit-level=moderate "$@"
  '';
}
