/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accounts from "../accounts.js";
import type * as admin from "../admin.js";
import type * as authors from "../authors.js";
import type * as botOptOut from "../botOptOut.js";
import type * as budget from "../budget.js";
import type * as cases from "../cases.js";
import type * as comments from "../comments.js";
import type * as compliance from "../compliance.js";
import type * as complianceActions from "../complianceActions.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as interpretations from "../interpretations.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_cases from "../lib/cases.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_diff from "../lib/diff.js";
import type * as lib_llm from "../lib/llm.js";
import type * as lib_observe from "../lib/observe.js";
import type * as lib_panel from "../lib/panel.js";
import type * as lib_postContext from "../lib/postContext.js";
import type * as lib_procedure from "../lib/procedure.js";
import type * as lib_protocol from "../lib/protocol.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as lib_site from "../lib/site.js";
import type * as lib_xClient from "../lib/xClient.js";
import type * as observability from "../observability.js";
import type * as postContexts from "../postContexts.js";
import type * as procedure from "../procedure.js";
import type * as resolutions from "../resolutions.js";
import type * as seed from "../seed.js";
import type * as submissions from "../submissions.js";
import type * as xBlocks from "../xBlocks.js";
import type * as xBotActions from "../xBotActions.js";
import type * as xContextActions from "../xContextActions.js";
import type * as xOAuth from "../xOAuth.js";
import type * as xOAuthHttp from "../xOAuthHttp.js";
import type * as xWebhookHttp from "../xWebhookHttp.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accounts: typeof accounts;
  admin: typeof admin;
  authors: typeof authors;
  botOptOut: typeof botOptOut;
  budget: typeof budget;
  cases: typeof cases;
  comments: typeof comments;
  compliance: typeof compliance;
  complianceActions: typeof complianceActions;
  crons: typeof crons;
  http: typeof http;
  interpretations: typeof interpretations;
  "lib/auth": typeof lib_auth;
  "lib/cases": typeof lib_cases;
  "lib/crypto": typeof lib_crypto;
  "lib/diff": typeof lib_diff;
  "lib/llm": typeof lib_llm;
  "lib/observe": typeof lib_observe;
  "lib/panel": typeof lib_panel;
  "lib/postContext": typeof lib_postContext;
  "lib/procedure": typeof lib_procedure;
  "lib/protocol": typeof lib_protocol;
  "lib/rateLimit": typeof lib_rateLimit;
  "lib/site": typeof lib_site;
  "lib/xClient": typeof lib_xClient;
  observability: typeof observability;
  postContexts: typeof postContexts;
  procedure: typeof procedure;
  resolutions: typeof resolutions;
  seed: typeof seed;
  submissions: typeof submissions;
  xBlocks: typeof xBlocks;
  xBotActions: typeof xBotActions;
  xContextActions: typeof xContextActions;
  xOAuth: typeof xOAuth;
  xOAuthHttp: typeof xOAuthHttp;
  xWebhookHttp: typeof xWebhookHttp;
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
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
