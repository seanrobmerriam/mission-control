/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agents from "../agents.js";
import type * as cleanup from "../cleanup.js";
import type * as crons from "../crons.js";
import type * as defaults from "../defaults.js";
import type * as demo from "../demo.js";
import type * as events from "../events.js";
import type * as exec from "../exec.js";
import type * as file from "../file.js";
import type * as inbox from "../inbox.js";
import type * as layouts from "../layouts.js";
import type * as lib from "../lib.js";
import type * as migrations from "../migrations.js";
import type * as missions from "../missions.js";
import type * as notifications from "../notifications.js";
import type * as run from "../run.js";
import type * as sandbox from "../sandbox.js";
import type * as schedules from "../schedules.js";
import type * as session from "../session.js";
import type * as watchdog from "../watchdog.js";
import type * as workers from "../workers.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agents: typeof agents;
  cleanup: typeof cleanup;
  crons: typeof crons;
  defaults: typeof defaults;
  demo: typeof demo;
  events: typeof events;
  exec: typeof exec;
  file: typeof file;
  inbox: typeof inbox;
  layouts: typeof layouts;
  lib: typeof lib;
  migrations: typeof migrations;
  missions: typeof missions;
  notifications: typeof notifications;
  run: typeof run;
  sandbox: typeof sandbox;
  schedules: typeof schedules;
  session: typeof session;
  watchdog: typeof watchdog;
  workers: typeof workers;
  workspaces: typeof workspaces;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  crons: import("@convex-dev/crons/_generated/component.js").ComponentApi<"crons">;
};
