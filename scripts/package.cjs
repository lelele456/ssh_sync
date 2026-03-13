const path = require("path");
const { spawnSync } = require("child_process");

const TARGETS = {
  darwin: {
    arm64: "node16-macos-arm64",
    x64: "node16-macos-x64"
  },
  linux: {
    arm64: "node16-linux-arm64",
    x64: "node16-linux-x64"
  },
  win32: {
    arm64: "node16-win-arm64",
    x64: "node16-win-x64"
  }
};

function parseArgs(argv) {
  const options = {};

  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index];
    const next = argv[index + 1];

    if (current === "--platform" && next) {
      options.platform = next;
      index += 1;
      continue;
    }

    if (current === "--arch" && next) {
      options.arch = next;
      index += 1;
      continue;
    }

    if (current === "--output" && next) {
      options.output = next;
      index += 1;
      continue;
    }
  }

  return options;
}

function resolvePkgTarget(platform, arch) {
  const platformTargets = TARGETS[platform];
  if (!platformTargets) {
    throw new Error(`pkg 打包暂不支持平台 ${platform}。`);
  }

  const target = platformTargets[arch];
  if (!target) {
    throw new Error(`pkg 打包暂不支持 ${platform}/${arch} 组合。`);
  }

  return target;
}

function resolveDefaultOutput(platform) {
  return platform === "win32" ? "bin/ssh-sync.exe" : "bin/ssh-sync";
}

function run() {
  const args = parseArgs(process.argv.slice(2));
  const platform = args.platform ?? process.platform;
  const arch = args.arch ?? process.arch;
  const target = resolvePkgTarget(platform, arch);
  const output = args.output ?? resolveDefaultOutput(platform);
  const pkgBin = require.resolve("pkg/lib-es5/bin.js");
  const entryFile = path.join("dist", "cli.js");

  console.log(`使用 pkg 目标 ${target} 打包到 ${output}`);

  const result = spawnSync(
    process.execPath,
    [pkgBin, "--targets", target, "--output", output, entryFile],
    {
      stdio: "inherit"
    }
  );

  if (result.error) {
    throw result.error;
  }

  if (typeof result.status === "number" && result.status !== 0) {
    process.exit(result.status);
  }
}

if (require.main === module) {
  run();
}

module.exports = {
  resolveDefaultOutput,
  resolvePkgTarget
};
