import assert from "node:assert/strict";
import test from "node:test";
import { getOAuthProviders } from "@oh-my-pi/pi-ai/oauth";
import { getOmpRuntime } from "@/lib/omp-runtime";
import { beginProviderLogin, removeProviderCredentials } from "@/lib/provider-login-sessions";
import { DELETE } from "../../api-key/[provider]/route.ts";
import { GET } from "./route.ts";

const login = getOAuthProviders().find((candidate) => candidate.available);
const provider = login.storeCredentialsAs ?? login.id;
const params = { params: Promise.resolve({ provider }) };

/** Collects every SSE event of a login stream until the server closes it. */
function collectEvents(response) {
  const events = [];
  const decoder = new TextDecoder();
  const done = (async () => {
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        events.push(JSON.parse(buffer.slice(5, end)));
        buffer = buffer.slice(end + 2);
      }
    }
  })();
  return { events, done };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function disconnect() {
  return DELETE(new Request(`http://localhost/api/auth/api-key/${provider}`, { method: "DELETE" }), params);
}

/** Replaces the SDK login with one that ignores its abort signal and stores a key once `release` is called. */
async function stubLogin() {
  const { authStorage } = await getOmpRuntime();
  const original = authStorage.oauth.login;
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  authStorage.oauth.login = async () => {
    started.resolve();
    await gate.promise;
    await authStorage.credentials.set(provider, { type: "api_key", key: "late-key", source: "login" });
    return { type: "api_key" };
  };
  return {
    authStorage,
    started: started.promise,
    release: gate.resolve,
    restore: () => { authStorage.oauth.login = original; },
  };
}

test("a login that finishes after Disconnect cannot restore the credential", async () => {
  const stub = await stubLogin();
  try {
    await stub.authStorage.credentials.set(provider, { type: "api_key", key: "first-key", source: "login" });
    const stream = collectEvents(await GET(new Request(`http://localhost/api/auth/login/${provider}`), params));
    await stub.started;

    let removed = false;
    const removal = disconnect().then((response) => { removed = true; return response; });
    await sleep(50);
    assert.equal(removed, false, "Disconnect waits for the running login to settle");

    stub.release();
    const response = await removal;
    await stream.done;

    assert.equal(response.status, 200);
    assert.deepEqual(stub.authStorage.credentials.list(provider), []);
    assert.deepEqual(stream.events.map((event) => event.type), ["cancelled"]);
  } finally {
    stub.restore();
    await stub.authStorage.credentials.remove(provider);
  }
});

test("a login that stores its key after the settle wait expired removes it again", async () => {
  const stub = await stubLogin();
  try {
    const stream = collectEvents(await GET(new Request(`http://localhost/api/auth/login/${provider}`), params));
    await stub.started;

    // Disconnect gives up waiting after 10 ms and removes the credential while the login is still running.
    await removeProviderCredentials(provider, () => stub.authStorage.credentials.remove(provider), 10);
    assert.deepEqual(stub.authStorage.credentials.list(provider), []);

    stub.release();
    await stream.done;

    assert.deepEqual(stub.authStorage.credentials.list(provider), [], "the late key is removed by the revoked login");
    assert.deepEqual(stream.events.map((event) => event.type), ["cancelled"]);
  } finally {
    stub.restore();
    await stub.authStorage.credentials.remove(provider);
  }
});

test("a login cannot start while Disconnect is removing the provider", async () => {
  const stub = await stubLogin();
  try {
    const first = collectEvents(await GET(new Request(`http://localhost/api/auth/login/${provider}`), params));
    await stub.started;
    const removal = disconnect();
    await sleep(20);

    const second = collectEvents(await GET(new Request(`http://localhost/api/auth/login/${provider}`), params));
    await second.done;
    assert.equal(second.events.length, 1);
    assert.equal(second.events[0].type, "error");

    stub.release();
    await removal;
    await first.done;
    assert.deepEqual(stub.authStorage.credentials.list(provider), []);
  } finally {
    stub.restore();
    await stub.authStorage.credentials.remove(provider);
  }
});

test("a login still running when the settle wait expires is revoked and refused afterwards", async () => {
  let aborted = false;
  const handle = beginProviderLogin("settle-timeout-provider", () => { aborted = true; });
  assert.ok(handle);
  assert.equal(handle.revoked, false);

  await removeProviderCredentials("settle-timeout-provider", async () => {
    assert.equal(aborted, true);
    assert.equal(handle.revoked, true);
    assert.equal(beginProviderLogin("settle-timeout-provider", () => {}), undefined);
  }, 10);

  handle.finish();
  const next = beginProviderLogin("settle-timeout-provider", () => {});
  assert.ok(next, "logins are accepted again once the removal is done");
  next.finish();
});
