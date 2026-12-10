import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import { ALL_TOOLS } from "../src/tools/index.js";

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string; description: string };

async function connect() {
  const mcp = createServer();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await (mcp as unknown as { server: { connect(t: unknown): Promise<void> } }).server.connect(serverSide);
  const client = new Client({ name: "server-info-test", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

describe("pump-fun-mcp server identity", () => {
  it("reports the package.json version in serverInfo", async () => {
    const client = await connect();
    expect(client.getServerVersion()?.version).toBe(pkg.version);
    await client.close();
  });

  it("advertises the number of tools tools/list actually returns", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.length).toBe(ALL_TOOLS.length);
    expect(pkg.description).toContain(`${tools.length} tools`);
    await client.close();
  });
});
