// Permission tests. Run: npm test (node:test + tsx). No database needed: a guard answers 403
// before a handler touches the database, and an allowed request is anything other than 403.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { api, API_ROUTERS } from "../src/api.js";
import { errorHandler } from "../src/lib/http.js";
import { ALL_PERMISSIONS, cleanPermissions, DEFAULT_ROLES, effectivePermissions, hasAny, SUPER_ADMIN } from "../src/lib/permissions.js";
import { roleDeleteError, roleEditError, roleKeyFromName, tempPassword, userChangeError } from "../src/lib/users.js";
import type { SessionUser } from "../src/lib/auth.js";

type Route = { method: string; path: string; guard: string };

/** Every route of every API router, with the label of its permission guard ("" when it has none). */
function listRoutes(): Route[] {
  const out: Route[] = [];
  for (const [base, router] of Object.entries(API_ROUTERS)) {
    for (const layer of (router as unknown as { stack: { route?: { path: string; methods: Record<string, boolean>; stack: { handle: { guard?: string } }[] } }[] }).stack) {
      if (!layer.route) continue;
      const guard = layer.route.stack.map((l) => l.handle.guard).find(Boolean) ?? "";
      for (const method of Object.keys(layer.route.methods)) out.push({ method: method.toUpperCase(), path: (base + layer.route.path).replace(/\/$/, ""), guard });
    }
  }
  return out;
}

const routes = listRoutes();

describe("route coverage", () => {
  it("finds the API routes", () => assert.ok(routes.length > 80, `only ${routes.length} routes found`));

  it("every API route checks a permission", () => {
    const open = routes.filter((r) => !r.guard).map((r) => `${r.method} ${r.path}`);
    assert.deepEqual(open, [], `routes without a permission guard: ${open.join(", ")}`);
  });

  it("only the store picker is open to any signed-in user", () => {
    assert.deepEqual(routes.filter((r) => r.guard === "signedIn").map((r) => `${r.method} ${r.path}`), ["GET /stores"]);
  });

  it("users and roles are Super admin only", () => {
    for (const r of routes.filter((r) => r.path.startsWith("/users") || r.path.startsWith("/roles"))) assert.equal(r.guard, "superAdmin", `${r.method} ${r.path}`);
  });
});

// ---- Over HTTP: a fake session sets req.user from test headers. ----

let server: Server;
let base = "";

const userWith = (permissions: string[], superAdmin = false): SessionUser => ({
  id: `test-${Math.random().toString(36).slice(2)}`,
  email: "t@example.com",
  name: "",
  roleId: "r",
  roleKey: superAdmin ? SUPER_ADMIN : "custom",
  roleName: superAdmin ? "Super admin" : "Custom",
  isSuperAdmin: superAdmin,
  permissions: superAdmin ? ALL_PERMISSIONS : permissions,
  mustChangePassword: false,
});

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = JSON.parse(req.get("x-test-user") ?? "null") ?? undefined;
    next();
  });
  app.use("/api", api);
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(() => server.close());

/** The status a route answers for this user. A request still running after 8 s passed its guard. */
async function statusFor(r: Route, user: SessionUser) {
  const url = base + r.path.replace(/:\w+/g, "x");
  try {
    const res = await fetch(url, {
      method: r.method,
      headers: { "x-test-user": JSON.stringify(user), "content-type": "application/json" },
      body: ["GET", "HEAD"].includes(r.method) ? undefined : "{}",
      signal: AbortSignal.timeout(8000),
    });
    await res.arrayBuffer();
    return res.status;
  } catch {
    return 0;
  }
}

const permsOf = (r: Route) => (r.guard.startsWith("can:") ? r.guard.slice(4).split("|") : []);

describe("403 without the permission", () => {
  const guarded = routes.filter((r) => r.guard !== "signedIn");

  it("a role with no permissions gets 403 on every guarded route", async () => {
    const user = userWith([]);
    const wrong: string[] = [];
    for (const r of guarded) if ((await statusFor(r, user)) !== 403) wrong.push(`${r.method} ${r.path}`);
    assert.deepEqual(wrong, []);
  });

  it("a role with every other permission still gets 403", async () => {
    const wrong: string[] = [];
    for (const r of guarded.filter((r) => r.guard.startsWith("can:"))) {
      const user = userWith(ALL_PERMISSIONS.filter((p) => !permsOf(r).includes(p)));
      if ((await statusFor(r, user)) !== 403) wrong.push(`${r.method} ${r.path}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("the route's own permission gets past the guard", async () => {
    // In parallel: allowed requests go on to the handler, which waits for the (absent) database.
    const checks = guarded
      .filter((r) => r.guard.startsWith("can:"))
      .flatMap((r) => permsOf(r).map(async (p) => ((await statusFor(r, userWith([p]))) === 403 ? `${r.method} ${r.path} with ${p}` : "")));
    assert.deepEqual((await Promise.all(checks)).filter(Boolean), []);
  });

  it("an Admin with every permission gets 403 on users and roles; the Super admin does not", async () => {
    const admin = userWith(ALL_PERMISSIONS);
    for (const r of routes.filter((r) => r.guard === "superAdmin")) {
      assert.equal(await statusFor(r, admin), 403, `${r.method} ${r.path}`);
      assert.notEqual(await statusFor(r, userWith([], true)), 403, `${r.method} ${r.path}`);
    }
  });

  it("specific examples: a Reviewer can approve but not generate; an Editor can generate but not approve", async () => {
    const reviewer = userWith(DEFAULT_ROLES.find((r) => r.key === "reviewer")!.permissions);
    const editor = userWith(DEFAULT_ROLES.find((r) => r.key === "editor")!.permissions);
    const approve = { method: "POST", path: "/assets/:id/approve", guard: "" };
    const generate = { method: "POST", path: "/generate/image", guard: "" };
    assert.notEqual(await statusFor(approve, reviewer), 403);
    assert.equal(await statusFor(generate, reviewer), 403);
    assert.notEqual(await statusFor(generate, editor), 403);
    assert.equal(await statusFor(approve, editor), 403);
  });

  it("no session user at all gets 403", async () => {
    const res = await fetch(`${base}/dashboard`);
    assert.equal(res.status, 403);
  });
});

// ---- Rules ----

describe("lockout rules", () => {
  const sa = { id: "a", roleKey: SUPER_ADMIN, active: true };

  it("you can't deactivate yourself or change your own role", () => {
    assert.match(userChangeError("a", sa, { active: false }, 3)!, /own account/);
    assert.match(userChangeError("a", sa, { roleKey: "admin" }, 3)!, /own role/);
    assert.equal(userChangeError("a", sa, { roleKey: SUPER_ADMIN }, 1), null);
  });

  it("the last active Super admin can't be demoted or deactivated", () => {
    assert.match(userChangeError("b", sa, { active: false }, 1)!, /at least one/);
    assert.match(userChangeError("b", sa, { roleKey: "viewer" }, 1)!, /at least one/);
    assert.equal(userChangeError("b", sa, { active: false }, 2), null);
  });

  it("other users can be changed freely", () => {
    assert.equal(userChangeError("a", { id: "b", roleKey: "editor", active: true }, { active: false, roleKey: "viewer" }, 1), null);
  });

  it("the Super admin role can't be edited; default roles and roles in use can't be deleted", () => {
    assert.ok(roleEditError({ key: SUPER_ADMIN }));
    assert.equal(roleEditError({ key: "admin" }), null);
    assert.ok(roleDeleteError({ key: "viewer", system: true }, 0));
    assert.match(roleDeleteError({ key: "x", system: false }, 2)!, /2 users/);
    assert.equal(roleDeleteError({ key: "x", system: false }, 0), null);
  });
});

describe("permission catalog", () => {
  it("Super admin always has every permission, whatever is stored", () => {
    assert.deepEqual(effectivePermissions(SUPER_ADMIN, []), ALL_PERMISSIONS);
    assert.ok(hasAny({ isSuperAdmin: true, permissions: [] }, ["media.approve"]));
  });

  it("unknown permissions are dropped", () => {
    assert.deepEqual(cleanPermissions(["media.view", "users.manage", "media.view", "x"]), ["media.view"]);
    assert.deepEqual(effectivePermissions("custom", ["roles.manage", "dashboard.view"]), ["dashboard.view"]);
  });

  it("default roles use only known permissions", () => {
    for (const r of DEFAULT_ROLES) assert.deepEqual(cleanPermissions(r.permissions), [...r.permissions].sort(), r.key);
  });

  it("helpers", () => {
    assert.equal(roleKeyFromName(" Content Reviewer! "), "content_reviewer");
    assert.match(tempPassword(), /^[a-z]+-[A-Za-z0-9]{4}-[a-z]+-\d{2}$/);
  });
});
