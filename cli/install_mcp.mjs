#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");
export const MCP_SERVER_PATH = path.join(REPO_ROOT, "mcp", "server.mjs");

export function getClientTargets(configRoot = null) {
  const home = configRoot || os.homedir();
  const appData = configRoot ? path.join(configRoot, "AppData", "Roaming") : (process.env.APPDATA || path.join(home, "AppData", "Roaming"));
  return [
    {
      id: "lmstudio",
      name: "LM Studio",
      configPath: path.join(home, ".lmstudio", "mcp.json"),
      detectDir: path.join(home, ".lmstudio")
    },
    {
      id: "claude",
      name: "Claude Desktop",
      configPath: path.join(appData, "Claude", "claude_desktop_config.json"),
      detectDir: path.join(appData, "Claude")
    },
    {
      id: "cursor",
      name: "Cursor",
      configPath: path.join(home, ".cursor", "mcp.json"),
      detectDir: path.join(home, ".cursor")
    },
    {
      id: "windsurf",
      name: "Windsurf",
      configPath: path.join(home, ".codeium", "windsurf", "mcp_config.json"),
      detectDir: path.join(home, ".codeium", "windsurf")
    }
  ];
}

export function buildServerEntry() {
  return {
    command: "node",
    args: [MCP_SERVER_PATH]
  };
}

export function scanMcpStatus(configRoot = null) {
  return getClientTargets(configRoot).map((t) => {
    const dirExists = fs.existsSync(t.detectDir);
    const fileExists = fs.existsSync(t.configPath);
    let installed = false;
    if (fileExists) {
      try {
        const parsed = JSON.parse(fs.readFileSync(t.configPath, "utf8"));
        installed = Boolean(parsed?.mcpServers?.maximum_velocity);
      } catch {}
    }
    return {
      id: t.id,
      name: t.name,
      configPath: t.configPath,
      detected: dirExists || fileExists,
      installed
    };
  });
}

export function installMcpClient(clientId, { dryRun = false, uninstall = false, configRoot = null } = {}) {
  const targets = getClientTargets(configRoot);
  const selected = clientId === "all" ? targets.filter((t) => fs.existsSync(t.detectDir) || fs.existsSync(t.configPath)) : targets.filter((t) => t.id === clientId);
  if (selected.length === 0) {
    throw new Error(`No matching/detected AI client found for "${clientId}".`);
  }

  const results = [];
  for (const target of selected) {
    if (uninstall && !fs.existsSync(target.configPath)) {
      results.push({ client: target.client, configPath: target.configPath, installed: false, skipped: true });
      continue;
    }
    let config = {};
    let backupPath = null;
    if (fs.existsSync(target.configPath)) {
      const raw = fs.readFileSync(target.configPath, "utf8");
      config = raw.trim() ? JSON.parse(raw) : {};
      if (!config || typeof config !== "object" || Array.isArray(config)) {
        throw new Error(`Invalid JSON object root in ${target.configPath}`);
      }
      if (!dryRun) {
        backupPath = `${target.configPath}.bak-${Date.now()}`;
        fs.copyFileSync(target.configPath, backupPath);
      }
    }
    if (!config.mcpServers || typeof config.mcpServers !== "object" || Array.isArray(config.mcpServers)) {
      config.mcpServers = {};
    }

    if (uninstall) {
      delete config.mcpServers.maximum_velocity;
    } else {
      config.mcpServers.maximum_velocity = buildServerEntry();
    }

    if (!dryRun) {
      fs.mkdirSync(path.dirname(target.configPath), { recursive: true });
      fs.writeFileSync(target.configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
    }

    results.push({
      id: target.id,
      name: target.name,
      configPath: target.configPath,
      backupPath,
      installed: !uninstall,
      dryRun
    });
  }
  return results;
}

function parseCli(argv) {
  const opts = { client: "all", status: false, dryRun: false, uninstall: false, configRoot: null, json: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--status") opts.status = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--uninstall") opts.uninstall = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--client" && argv[i + 1]) opts.client = argv[++i];
    else if (a === "--config-root" && argv[i + 1]) opts.configRoot = argv[++i];
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseCli(process.argv);
  if (opts.status) {
    const status = scanMcpStatus(opts.configRoot);
    console.log(opts.json ? JSON.stringify(status, null, 2) : status.map((s) => `${s.name}: detected=${s.detected} installed=${s.installed} (${s.configPath})`).join("\n"));
  } else {
    const res = installMcpClient(opts.client, { dryRun: opts.dryRun, uninstall: opts.uninstall, configRoot: opts.configRoot });
    console.log(opts.json ? JSON.stringify(res, null, 2) : res.map((r) => `${r.name}: ${r.installed ? "INSTALLED" : "REMOVED"} -> ${r.configPath}`).join("\n"));
  }
}
