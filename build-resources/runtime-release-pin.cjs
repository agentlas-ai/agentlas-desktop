"use strict";
// The bundled engine comes from the standalone Agentlas OS channel only: tag `os-vX.Y.Z`, asset `agentlas-os-runtime-vX.Y.Z.tar.gz`.
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
function allowedRef(ref, version) {
  return typeof version === "string" && SEMVER.test(version) && ref === `os-v${version}`;
}
function allowedAsset(ref, version, asset) {
  return allowedRef(ref, version) && asset === `agentlas-os-runtime-v${version}.tar.gz`;
}
module.exports = { allowedRef, allowedAsset };
