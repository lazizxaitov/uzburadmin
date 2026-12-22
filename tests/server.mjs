// Run after npm run build. Only the built server and disposable local databases are used.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const host = "127.0.0.1";
const apiKey = "integration-only";

export function tempDatabase(t) {
  const dir = mkdtempSync(join(tmpdir(), "uzbur-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "test.sqlite");
}

export async function withServer(file, run, env = {}) {
  const probe = createServer().listen(0, host);
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  await once(probe, "close");

  const messages = [];
  const server = spawn(process.execPath, ["--import", "./tests/local-sms.mjs", ".next/standalone/server.js"], {
    env: {
      ...env,
      HOSTNAME: host, PORT: String(port), NEXT_TELEMETRY_DISABLED: "1",
      UZBUR_DB_PATH: file, UZBUR_DATA_DIR: dirname(file), MOBILE_API_KEY: env.MOBILE_API_KEY ?? apiKey,
    },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
    timeout: 15000,
  });
  server.on("message", message => messages.push(message));
  const stopped = once(server, "exit");
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      if (!line.includes("Ready")) continue;
      const api = (path, { body, method, headers } = {}) =>
        fetch(`http://${host}:${port}/api/${path}`, {
          headers: { "content-type": "application/json", ...headers },
          method: method ?? (body ? "POST" : "GET"),
          body: JSON.stringify(body),
          redirect: "error",
        });
      const publicApi = async (path, body) => {
        const response = await api("public/" + path, { body, headers: { "x-api-key": apiKey } });
        assert.equal(response.status, 200);
        return response.json();
      };
      return await run(publicApi, api, messages);
    }
    assert.fail("Standalone server did not start");
  } finally {
    server.kill();
    await stopped;
  }
}
