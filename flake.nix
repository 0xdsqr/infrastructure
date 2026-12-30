{
  description = "Core homelab infrastructure managed with Alchemy and Argo CD";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      treefmt-nix,
      ...
    }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-linux"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
      pkgsFor = system: import nixpkgs { inherit system; };
      packagesFor = system: import ./nix/packages { pkgs = pkgsFor system; };
      treefmtFor = system: treefmt-nix.lib.evalModule (pkgsFor system) ./nix/treefmt.nix;
    in
    {
      apps = forAllSystems (
        system:
        let
          app = name: description: {
            type = "app";
            program = nixpkgs.lib.getExe (packagesFor system).${name};
            meta = { inherit description; };
          };
        in
        nixpkgs.lib.mapAttrs app {
          gitops-promote = "Verify a source build and select it for production";
          gitops-release-pr = "Open a pull request for the selected release";
          security-audit = "Audit JavaScript dependencies";
        }
      );

      checks = forAllSystems (
        system:
        import ./nix/checks {
          packages = packagesFor system;
          pkgs = pkgsFor system;
          treefmtCheck = (treefmtFor system).config.build.check self;
        }
      );

      devShells = forAllSystems (system: {
        default = import ./nix/devshell.nix {
          pkgs = pkgsFor system;
          inherit (packagesFor system) nodeModules;
          treefmtWrapper = (treefmtFor system).config.build.wrapper;
        };
      });

      formatter = forAllSystems (system: (treefmtFor system).config.build.wrapper);
      packages = forAllSystems (system: packagesFor system);
    };
}
