import test from "node:test";
import assert from "node:assert/strict";
import { isSameOriginMutation, rejectCrossOriginMutation } from "../lib/request-security.js";

function request(url, origin) {
  return {
    url,
    headers: {
      get(name) {
        return name.toLowerCase() === "origin" ? origin ?? null : null;
      },
    },
  };
}

const responseFactory = {
  json(body, options) {
    return { body, options };
  },
};

test("accepts a same-origin browser mutation", () => {
  assert.equal(
    isSameOriginMutation(request("https://app.example.test/api/tasks", "https://app.example.test")),
    true,
  );
});

test("rejects a cross-origin browser mutation", () => {
  assert.equal(
    isSameOriginMutation(request("https://app.example.test/api/tasks", "https://attacker.example")),
    false,
  );
});

test("rejects malformed Origin values", () => {
  assert.equal(
    isSameOriginMutation(request("https://app.example.test/api/tasks", "not a valid origin")),
    false,
  );
});

test("compares origins including scheme and port", () => {
  assert.equal(
    isSameOriginMutation(request("https://app.example.test:8443/api/tasks", "https://app.example.test")),
    false,
  );
  assert.equal(
    isSameOriginMutation(request("https://app.example.test/api/tasks", "http://app.example.test")),
    false,
  );
});

test("allows requests without Origin for documented server-to-server clients", () => {
  assert.equal(isSameOriginMutation(request("https://app.example.test/api/tasks")), true);
});

test("returns a 403 response for a cross-origin mutation and null for same-origin", () => {
  const blocked = rejectCrossOriginMutation(
    request("https://app.example.test/api/tasks", "https://attacker.example"),
    responseFactory,
  );
  assert.equal(blocked.options.status, 403);
  assert.match(blocked.body.error, /could not be verified/i);

  assert.equal(
    rejectCrossOriginMutation(
      request("https://app.example.test/api/tasks", "https://app.example.test"),
      responseFactory,
    ),
    null,
  );
});
