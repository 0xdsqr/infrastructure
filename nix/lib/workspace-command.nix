{
  command,
  extraNativeBuildInputs ? [ ],
  lib,
  name,
  nodeModules,
  pkgs,
}:
let
  src = import ./source.nix { inherit lib; };
in
pkgs.stdenvNoCC.mkDerivation {
  inherit name src;

  nativeBuildInputs = [ pkgs.nodejs_26 ] ++ extraNativeBuildInputs;

  dontConfigure = true;

  buildPhase = ''
    runHook preBuild

    export HOME="$TMPDIR/home"
    mkdir -p "$HOME"

    ln -s ${nodeModules}/node_modules node_modules

    export PATH="$PWD/node_modules/.bin:$PATH"

    ${command}

    runHook postBuild
  '';

  installPhase = ''
    touch "$out"
  '';
}
