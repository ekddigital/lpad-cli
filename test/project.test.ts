import assert from "node:assert/strict";
import test from "node:test";
import { repoFromRemote } from "../src/git.js";
import { isUnsupported, ApiError } from "../src/http.js";
import { looksSecret } from "../src/secrets.js";

test("git remotes reduce to owner/name without credentials", () => {
  for (const url of [
    "git@github.com:Acme/Shop.git",
    "https://github.com/acme/shop",
    "https://user:tok@github.com/acme/shop.git/",
    "ssh://git@github.com/acme/shop.git",
  ]) {
    assert.equal(repoFromRemote(url), "acme/shop");
  }
});

test("a missing route differs from a missing record", () => {
  assert.equal(isUnsupported(new ApiError("x", 405)), true);
  assert.equal(isUnsupported(new ApiError("x", 404)), true);
  assert.equal(isUnsupported(new ApiError("x", 404, "NOT_FOUND")), false);
});

test("secret-looking variables are recognised", () => {
  assert.ok(looksSecret("NEXTAUTH_SECRET"));
  assert.ok(looksSecret("CACHE", "redis://u:p@host"));
  assert.ok(!looksSecret("NEXT_PUBLIC_API_KEY"));
  assert.ok(!looksSecret("PORT", "3000"));
});
