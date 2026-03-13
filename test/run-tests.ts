import assert from "assert";
import os from "os";
import { promises as fs } from "fs";
import path from "path";

import {
  appendProjectIgnorePatterns,
  readProjectIgnoreFile
} from "../src/services/projectIgnore";
import { ensureGlobalConfigFile } from "../src/services/globalConfig";
import { resolveConfig } from "../src/services/configLoader";
import { parseHostInput } from "../src/utils/hostInput";
import { IgnoreMatcher } from "../src/utils/ignore";
import {
  normalizeRelativePath,
  joinRemotePath,
  resolveRemoteRootDir
} from "../src/utils/path";
import { Logger } from "../src/utils/logger";
import { parseSshConfig, resolveSSHConfig } from "../src/utils/sshConfig";
import { isAuthenticationError } from "../src/utils/sshError";
const { resolvePkgTarget, resolveDefaultOutput } = require("../scripts/package.cjs");

function testIgnoreMatcher(): void {
  const matcher = new IgnoreMatcher("/workspace/project", [".git/", "node_modules/", "*.log"]);

  assert.equal(matcher.shouldIgnore("/workspace/project/node_modules/", true), true);
  assert.equal(matcher.shouldIgnore("/workspace/project/src/app.log"), true);
  assert.equal(matcher.shouldIgnore("/workspace/project/src/app.ts"), false);
}

function testPathHelpers(): void {
  assert.equal(
    normalizeRelativePath("/workspace/project", "/workspace/project/src/index.ts"),
    "src/index.ts"
  );
  assert.equal(joinRemotePath("/tmp", "src/index.ts"), "/tmp/src/index.ts");
  assert.equal(
    resolveRemoteRootDir("/tmp", "/workspace/project"),
    "/tmp/project"
  );
  assert.equal(
    resolveRemoteRootDir("/tmp/project", "/workspace/project"),
    "/tmp/project"
  );
}

function testHostInputParser(): void {
  assert.deepEqual(parseHostInput("deploy@10.0.0.8"), {
    mode: "direct",
    hostAlias: "10.0.0.8",
    inlineUser: "deploy"
  });
  assert.deepEqual(parseHostInput("db.internal"), {
    mode: "direct",
    hostAlias: "db.internal"
  });
  assert.deepEqual(parseHostInput("deploy@db.internal"), {
    mode: "direct",
    hostAlias: "db.internal",
    inlineUser: "deploy"
  });
  assert.deepEqual(parseHostInput("dev-box"), {
    mode: "alias",
    hostAlias: "dev-box"
  });
  assert.throws(
    () => parseHostInput("deploy@dev-box"),
    /user@alias/
  );
  assert.deepEqual(parseHostInput("localhost"), {
    mode: "direct",
    hostAlias: "localhost"
  });
}

function testSshConfigParser(): void {
  const sections = parseSshConfig(`
Host *
  User default-user
  Port 22

Host dev-box
  HostName 10.0.0.8
  User deploy
  IdentityFile ~/.ssh/id_rsa
`);

  assert.equal(sections.length, 2);
  const defaultSection = sections[0];
  const hostSection = sections[1];
  assert.ok(defaultSection);
  assert.ok(hostSection);
  assert.equal(defaultSection.options.user?.[0]?.value, "default-user");
  assert.equal(hostSection.options.hostname?.[0]?.value, "10.0.0.8");
}

function testPackageTargetResolver(): void {
  assert.equal(resolvePkgTarget("linux", "x64"), "node16-linux-x64");
  assert.equal(resolvePkgTarget("darwin", "arm64"), "node16-macos-arm64");
  assert.equal(resolvePkgTarget("win32", "x64"), "node16-win-x64");
  assert.equal(resolveDefaultOutput("linux"), "bin/ssh-sync");
  assert.equal(resolveDefaultOutput("win32"), "bin/ssh-sync.exe");
  assert.throws(() => resolvePkgTarget("linux", "ppc64"), /暂不支持/);
}

function testAuthenticationErrorMatcher(): void {
  assert.equal(
    isAuthenticationError(new Error("All configured authentication methods failed")),
    true
  );
  assert.equal(isAuthenticationError(new Error("Permission denied, please try again.")), true);
  assert.equal(isAuthenticationError(new Error("connect ECONNREFUSED 127.0.0.1:22")), false);
}

async function testResolveSshConfig(): Promise<void> {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "ssh-sync-ssh-config-test-"));
  const previousHome = process.env.HOME;

  try {
    process.env.HOME = tempHome;
    const sshDir = path.join(tempHome, ".ssh");
    const includeDir = path.join(sshDir, "conf.d");
    const includeKeysDir = path.join(includeDir, "keys");

    await fs.mkdir(includeKeysDir, { recursive: true });
    await fs.writeFile(path.join(sshDir, "global.key"), "GLOBAL-KEY", "utf8");
    await fs.writeFile(path.join(includeKeysDir, "dev-box.key"), "DEV-BOX-KEY", "utf8");

    await fs.writeFile(
      path.join(sshDir, "config"),
      `
Include conf.d/*.conf
Host *
  User default-user
  Port 22
  IdentityFile ~/.ssh/global.key
`,
      "utf8"
    );

    await fs.writeFile(
      path.join(includeDir, "dev.conf"),
      `
Host dev-* !dev-blocked
  User deploy
  Port 2200

Host dev-box
  HostName 10.0.0.8
  IdentityFile keys/%n.key
`,
      "utf8"
    );

    const resolved = await resolveSSHConfig({
      alias: "dev-box",
      logger: new Logger("error")
    });

    assert.equal(resolved.host, "10.0.0.8");
    assert.equal(resolved.username, "deploy");
    assert.equal(resolved.port, 2200);
    assert.equal(resolved.privateKeyPath, path.join(includeKeysDir, "dev-box.key"));
    assert.equal(resolved.privateKey?.toString("utf8"), "DEV-BOX-KEY");

    const negated = await resolveSSHConfig({
      alias: "dev-blocked",
      logger: new Logger("error")
    });

    assert.equal(negated.username, "default-user");
    assert.equal(negated.port, 22);
    assert.equal(negated.privateKeyPath, path.join(sshDir, "global.key"));
  } finally {
    if (previousHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = previousHome;
    }

    await fs.rm(tempHome, { recursive: true, force: true });
  }
}

async function testGlobalConfigFile(): Promise<void> {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "ssh-sync-global-config-test-"));
  const previousHome = process.env.HOME;

  try {
    process.env.HOME = tempHome;

    const initial = await ensureGlobalConfigFile();
    assert.equal(initial.created, true);
    assert.equal(initial.path, path.join(tempHome, ".ssh_sync", "config.yml"));

    const initialContent = await fs.readFile(initial.path, "utf8");
    assert.match(initialContent, /remoteDir: \/tmp/);

    const second = await ensureGlobalConfigFile();
    assert.equal(second.created, false);
    assert.equal(second.path, initial.path);
  } finally {
    if (previousHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = previousHome;
    }

    await fs.rm(tempHome, { recursive: true, force: true });
  }
}

async function testResolveConfigWithGlobalDefaults(): Promise<void> {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "ssh-sync-global-merge-home-"));
  const tempProject = await fs.mkdtemp(path.join(os.tmpdir(), "ssh-sync-global-merge-project-"));
  const previousHome = process.env.HOME;
  const previousCwd = process.cwd();

  try {
    process.env.HOME = tempHome;
    process.chdir(tempProject);

    const sshDir = path.join(tempHome, ".ssh");
    await fs.mkdir(sshDir, { recursive: true });
    await fs.writeFile(
      path.join(sshDir, "config"),
      `
Host global-box
  HostName 10.0.0.9
  User deploy
  Port 22
`,
      "utf8"
    );

    const globalConfig = await ensureGlobalConfigFile();
    await fs.writeFile(
      globalConfig.path,
      `
host: global-box
remoteDir: /srv/global
debounceMs: 2500
logLevel: warn
ignore:
  - "*.tmp"
`,
      "utf8"
    );

    const localConfigPath = path.join(tempProject, "ssh-sync.yml");
    await fs.writeFile(
      localConfigPath,
      `
remoteDir: /srv/project
logLevel: debug
ignore:
  - "dist/"
`,
      "utf8"
    );

    const resolved = await resolveConfig({}, new Logger("error"));
    const realLocalConfigPath = await fs.realpath(localConfigPath);
    const realGlobalConfigPath = await fs.realpath(globalConfig.path);
    const realResolvedConfigPath = resolved.configPath
      ? await fs.realpath(resolved.configPath)
      : undefined;
    const realResolvedGlobalConfigPath = await fs.realpath(resolved.globalConfigPath);

    assert.equal(realResolvedConfigPath, realLocalConfigPath);
    assert.equal(realResolvedGlobalConfigPath, realGlobalConfigPath);
    assert.equal(resolved.globalConfigCreated, false);
    assert.equal(resolved.remoteDir, "/srv/project");
    assert.equal(
      resolved.remoteRootDir,
      `/srv/project/${path.basename(tempProject)}`
    );
    assert.equal(resolved.logLevel, "debug");
    assert.equal(resolved.debounceMs, 2500);
    assert.ok(resolved.ignore.includes("*.tmp"));
    assert.ok(resolved.ignore.includes("dist/"));
    assert.equal(resolved.ssh.host, "10.0.0.9");
    assert.equal(resolved.ssh.username, "deploy");
  } finally {
    process.chdir(previousCwd);

    if (previousHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = previousHome;
    }

    await fs.rm(tempHome, { recursive: true, force: true });
    await fs.rm(tempProject, { recursive: true, force: true });
  }
}

async function testProjectIgnoreFile(): Promise<void> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ssh-sync-ignore-test-"));

  try {
    const initial = await readProjectIgnoreFile(tempRoot);
    assert.equal(initial.created, true);
    assert.equal(initial.patterns.length, 0);

    const appendResult = await appendProjectIgnorePatterns(tempRoot, [
      "dist/",
      "*.log",
      "dist/"
    ]);
    assert.deepEqual(appendResult.added, ["dist/", "*.log"]);
    assert.deepEqual(appendResult.skipped, []);

    const secondAppend = await appendProjectIgnorePatterns(tempRoot, ["dist/", "coverage/"]);
    assert.deepEqual(secondAppend.added, ["coverage/"]);
    assert.deepEqual(secondAppend.skipped, ["dist/"]);

    const loaded = await readProjectIgnoreFile(tempRoot);
    assert.deepEqual(loaded.patterns, ["dist/", "*.log", "coverage/"]);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  testIgnoreMatcher();
  testPathHelpers();
  testHostInputParser();
  testSshConfigParser();
  testPackageTargetResolver();
  testAuthenticationErrorMatcher();
  await testGlobalConfigFile();
  await testResolveSshConfig();
  await testResolveConfigWithGlobalDefaults();
  await testProjectIgnoreFile();
  console.log("All tests passed.");
}

void main();
