import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { MCP_TOOLS, TestBluffMcpServer } from "../src/mcp/server.js";
import { startStudioServer } from "../src/studio/server.js";

describe("native MCP server & Live Web Studio", () => {
  it("completes MCP initialize, tools/list, demo autopsy, survivors query, and SARIF export", async () => {
    const mcp = new TestBluffMcpServer();

    const init = await mcp.handleRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
    assert.strictEqual(init?.jsonrpc, "2.0");
    assert.strictEqual((init?.result as { serverInfo: { name: string } }).serverInfo.name, "testbluff");

    const list = await mcp.handleRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (list?.result as { tools: typeof MCP_TOOLS }).tools;
    assert.strictEqual(tools.length, 6);

    const demoCall = await mcp.handleRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "testbluff_run_demo", arguments: { max_mutants: 8 } },
    });
    const demoPayload = JSON.parse(
      (demoCall?.result as { content: Array<{ text: string }> }).content[0]!.text
    );
    assert.strictEqual(demoPayload.summary.verdict, "BLUFFING");
    assert.ok(demoPayload.topSurvivors.length > 0);

    const survCall = await mcp.handleRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "testbluff_get_survivors", arguments: { severity: "critical", limit: 5 } },
    });
    const survPayload = JSON.parse(
      (survCall?.result as { content: Array<{ text: string }> }).content[0]!.text
    );
    assert.ok(survPayload.returned > 0);
    assert.ok(survPayload.survivors[0].suggestion.code.length > 10);

    const outSarif = path.join(os.tmpdir(), `testbluff-mcp-${Date.now()}.sarif`);
    try {
      const repCall = await mcp.handleRequest({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "testbluff_generate_report",
          arguments: { format: "sarif", output_path: outSarif },
        },
      });
      const repPayload = JSON.parse(
        (repCall?.result as { content: Array<{ text: string }> }).content[0]!.text
      );
      assert.strictEqual(fs.existsSync(repPayload.written), true);
      const parsedSarif = JSON.parse(fs.readFileSync(outSarif, "utf8"));
      assert.strictEqual(parsedSarif.version, "2.1.0");
    } finally {
      fs.rmSync(outSarif, { force: true });
    }
  });

  it("serves Live Web Studio HTML, JSON report, and SARIF endpoints over localhost", async () => {
    const studio = await startStudioServer({
      port: 0,
      demoMode: true,
      runOptions: { rootDir: process.cwd(), maxMutants: 8 },
    });

    try {
      const report = await studio.triggerRun();
      assert.ok(report);
      assert.strictEqual(report!.summary.verdict, "BLUFFING");

      const htmlRes = await fetch(`${studio.url}/`);
      assert.strictEqual(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes("TESTBLUFF"));
      assert.ok(html.includes("IS_LIVE_STUDIO = true"));

      const apiRes = await fetch(`${studio.url}/api/report`);
      assert.strictEqual(apiRes.status, 200);
      const apiJson = (await apiRes.json()) as { summary: { verdict: string } };
      assert.strictEqual(apiJson.summary.verdict, "BLUFFING");

      const sarifRes = await fetch(`${studio.url}/api/sarif`);
      assert.strictEqual(sarifRes.status, 200);
      const sarifJson = (await sarifRes.json()) as { version: string };
      assert.strictEqual(sarifJson.version, "2.1.0");
    } finally {
      await studio.close();
    }
  });
});
