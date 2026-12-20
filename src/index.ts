/**
 * @animspec/puppet: the `puppet` plugin for animspec (spec 038). Register it
 * with `registerPlugin(puppet)`; spec layers use the type `ext:puppet/mesh` and
 * declare `"plugins": { "puppet": { "version": "<this version>" } }`.
 */
import type { Plugin } from "animspec";
import { mesh } from "./mesh.js";
import { VERSION } from "./version.js";

const puppet: Plugin = {
  id: "puppet",
  version: VERSION,
  licence: "Apache-2.0",
  primitives: [mesh],
};

export default puppet;
export { mesh, VERSION };
