# ssh-sync

跨平台 CLI 工具，监听本地目录文件变化，并通过 SSH 将有意义的改动同步到远程目录。

## 当前状态

- 已提供 TypeScript + Node.js 的 MVP 骨架
- 支持首次扫描、本地文件监听、MD5 差异判断、SFTP 上传、失败重试
- `info` 级别改为单行进度条展示同步状态，不再为每个成功文件单独打印一条日志
- 默认同步方向为本地到远程，默认同步到远程 `/tmp/<当前目录名>/`
- 支持打包为独立可执行文件，而不是要求用户手动执行 `node dist/cli.js`
- 支持为每个项目自动生成独立的 `.ssh-sync.ignore` 文件
- 支持通过命令追加 ignore 规则
- 本地目标平台定义为 `macOS + Windows + Linux`

## 平台兼容性

- 本地运行平台：`macOS`、`Windows`、`Linux`
- 远程目标平台：支持 SSH/SFTP 的类 Unix 主机，默认父目录 `/tmp`
- 当前已验证：`macOS`
- 当前未实机验证但按实现目标支持：`Windows`、`Linux`

## 安装

```bash
npm install
```

## 开发运行

```bash
npm run dev -- watch --host my-server
```

也支持直接把用户名写进 host：

```bash
npm run dev -- watch --host deploy@10.0.0.8
```

如果你要直连主机而不走 alias，也可以写成：

```bash
npm run dev -- watch --host 10.0.0.8 --user deploy
```

执行 `watch` 后，工具会先在控制台提示输入 SSH 密码；密码只存在当前进程内存里，不会写进配置文件，也不会保存到磁盘。如果密码输错，会继续给你重新输入的机会，最多尝试 5 次。

远端路径映射规则：

- 默认会把本地根目录名保留下来
- 例如你在 `~/work/demo-app` 下执行，且 `--remote-dir /tmp`，实际同步目标是 `/tmp/demo-app/...`
- 如果你显式传了 `--remote-dir /tmp/demo-app`，工具不会再重复拼出两层 `demo-app`

## 全局默认配置

程序第一次运行时，会自动初始化：

```bash
~/.ssh_sync/config.yml
```

这个文件只会在第一次运行时创建一次，后续不会覆盖你的修改。配置优先级是：

```text
命令行参数 > 项目配置文件 > ~/.ssh_sync/config.yml > 内置默认值
```

## 构建可执行文件

在当前平台生成独立可执行文件：

```bash
npm run package
```

说明：

- 默认打包不会跟随你本机安装的 Node 主版本
- 即使本机是 Node 24，`npm run package` 也会固定使用 `pkg` 支持的目标版本，避免出现 `No available node version satisfies 'node24'`

默认会在 `bin/` 下生成当前平台对应的可执行文件：

- macOS/Linux: `bin/ssh-sync`
- Windows: `bin/ssh-sync.exe`（需在 Windows 主机或 Windows CI 上执行 `npm run package`）

按目标平台单独打包：

```bash
npm run package:linux
npm run package:macos
npm run package:windows
```

建议：

- Linux 二进制优先在 Linux 主机或 Linux CI 中生成
- Windows 二进制优先在 Windows 主机或 Windows CI 中生成
- `npm run package` 仍然是最稳妥的“当前主机平台”打包方式

## 执行可执行文件

```bash
./bin/ssh-sync watch \
  --host my-server \
  --remote-dir /tmp \
  --root . \
  --config ./ssh-sync.yml \
  --debounce 1000 \
  --log-level info
```

Windows 下对应为：

```powershell
.\bin\ssh-sync.exe watch --host my-server
```

说明：

- 当前仓库已经验证可以在本机生成 macOS 可执行文件
- Linux 和 Windows 可执行文件建议在对应平台环境中用同一套源码和命令生成

## 项目级 ignore 文件

首次在某个项目目录运行 `watch`，或执行 `ignore add` 命令时，会自动在该目录生成：

```bash
.ssh-sync.ignore
```

文件格式是一行一个规则，例如：

```text
dist/
*.log
coverage/
```

这个文件本身会被工具默认忽略，不会再被同步到远程。

## 添加 ignore 规则

```bash
ssh-sync ignore add "dist/" "*.log"
```

也可以指定项目目录：

```bash
ssh-sync ignore add "coverage/" --root /path/to/project
```

## SSH 配置兼容性

当前版本会优先读取 `~/.ssh/config`，并兼容常见配置项：

- `Host`
- `HostName`
- `User`
- `Port`
- `IdentityFile`
- `IdentityAgent`
- `Include`

同时支持：

- Host 通配符匹配
- `!pattern` 排除匹配
- `IdentityFile` 中的 `~`、`%n`、`%h`、`%p`、`%r`、`%d` 等常见 token 展开

限制：

- `.ssh/config` 本身不存储 SSH 密码，所以工具仍然不会从这里解析“密码”
- 当前认证支持私钥、`SSH agent`，以及启动时在控制台交互输入密码
- 支持三种等价使用方式：
  - `--host alias`
  - `--host ip --user user`
  - `--host user@ip`
- 若同时传了 `--user`，则 `--user` 优先于 `user@ip` 中的用户名
- `--host user@alias` 不受支持；如果需要覆盖 alias 对应的用户名，请使用 `--host alias --user user`
- 密码不会保存；每次运行 `watch` 都会在控制台重新输入
- 若认证失败，控制台会提示重新输入密码，最多 5 次

## 配置文件示例

参考 [ssh-sync.example.yml](/Users/heleqi/Documents/work/ssh_sync_tools/ssh-sync.example.yml)。

## 当前约束

- 仅支持本地到远程单向同步
- 本地删除不会删除远程文件
- 远程独有文件不会被拉回本地
- 冲突场景下默认本地覆盖远程
- Linux 与 Windows 当前仍缺少实机联调验证
