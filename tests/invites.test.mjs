import { test } from "node:test";
import assert from "node:assert/strict";
import { createInviteService, memoryInviteStore } from "../server/invites.mjs";

const T0 = 1_700_000_000_000;

test("create returns id+secret once; store keeps only the hash", async () => {
  const store = memoryInviteStore();
  const svc = createInviteService(store);
  const r = await svc.create({ now: T0 });
  assert.equal(r.status, 201);
  assert.ok(r.body.id && r.body.secret);
  const stored = [...store._map.values()][0];
  assert.ok(!JSON.stringify(stored).includes(r.body.secret));
  assert.equal(stored.status, "pending");
});

test("peek never consumes: claim still works after peeks", async () => {
  const svc = createInviteService(memoryInviteStore());
  const { body } = await svc.create({ now: T0 });
  assert.equal((await svc.peek({ id: body.id, now: T0 + 1000 })).status, 200);
  assert.equal((await svc.peek({ id: body.id, now: T0 + 2000 })).status, 200);
  const claim = await svc.claim({ id: body.id, secret: body.secret, now: T0 + 3000 });
  assert.equal(claim.status, 200);
});

test("second claim is a conflict; wrong secret is forbidden", async () => {
  const svc = createInviteService(memoryInviteStore());
  const { body } = await svc.create({ now: T0 });
  assert.equal((await svc.claim({ id: body.id, secret: "wrong", now: T0 })).status, 403);
  assert.equal((await svc.claim({ id: body.id, secret: body.secret, now: T0 })).status, 200);
  assert.equal((await svc.claim({ id: body.id, secret: body.secret, now: T0 })).status, 409);
});

test("expired invites cannot be claimed or peeked as live", async () => {
  const svc = createInviteService(memoryInviteStore());
  const { body } = await svc.create({ now: T0, ttlMs: 60_000 });
  assert.equal((await svc.peek({ id: body.id, now: T0 + 61_000 })).status, 410);
  assert.equal((await svc.claim({ id: body.id, secret: body.secret, now: T0 + 61_000 })).status, 410);
});

test("cancel blocks claiming; claimed cannot be cancelled", async () => {
  const svc = createInviteService(memoryInviteStore());
  const a = (await svc.create({ now: T0 })).body;
  assert.equal((await svc.cancel({ id: a.id, secret: a.secret, now: T0 })).status, 200);
  assert.equal((await svc.claim({ id: a.id, secret: a.secret, now: T0 })).status, 410);
  const b = (await svc.create({ now: T0 })).body;
  await svc.claim({ id: b.id, secret: b.secret, now: T0 });
  assert.equal((await svc.cancel({ id: b.id, secret: b.secret, now: T0 })).status, 409);
});

test("create rate limit trips after the ceiling", async () => {
  const svc = createInviteService(memoryInviteStore());
  let last;
  for (let i = 0; i < 11; i++) last = await svc.create({ source: "1.2.3.4", now: T0 });
  assert.equal(last.status, 429);
});
