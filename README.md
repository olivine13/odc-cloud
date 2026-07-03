# ODC Cloud Project

基于 **systemd-nspawn** 的多用户开发容器管理平台。通过 Web 后台统一管理用户容器、端口转发、WebSSH 终端，以及容器内 ODC 开发环境的初始化与运维。

主代码位于 `[odc-cloud/](odc-cloud/)` 目录，采用前后端分离的 monorepo 结构。

---

## 1. 项目简介和作用

### 是什么

ODC Cloud 运行在 Linux 宿主机上，为团队提供「一人一个隔离开发容器」的管理能力。管理员在 Web 界面创建用户后，系统会自动完成：

- 宿主机系统用户与 systemd-nspawn 容器（`dev-<用户名>`）的创建
- SSH 端口映射、容器内网 IP 分配
- 磁盘配额、NAT/iptables 规则维护

开发者通过浏览器或 VS Code Remote SSH 进入自己的容器进行开发；管理员可集中查看容器状态、操作日志，并管理 ODC 服务生命周期。

### 解决什么问题


| 场景       | 平台能力                            |
| -------- | ------------------------------- |
| 批量开通开发环境 | 单用户/批量创建，脚本自动化 provisioning     |
| 容器内开发调试  | WebSSH 终端（xterm.js + WebSocket） |
| 对外暴露容器服务 | 端口转发（宿主机端口 → 容器端口）              |
| ODC 开发环境 | 初始化 CLI、写入配置、pm2 启停 ODC 服务      |
| 运维可观测    | 仪表盘统计、操作日志、ODC 状态实时推送           |


### 仓库结构

```
odc-cloud-project/
├── README.md                    # 本文件
├── odc-settings.json.example    # ODC settings.json 模板
├── docs/archive/                # 历史文档
└── odc-cloud/                   # 主工程（monorepo）
    ├── backend/                 # Express API 服务
    ├── frontend/                # React 管理界面
    ├── infra/                   # 宿主机脚本与 nspawn 配置（.tpl 源文件）
    ├── SPEC.md                  # 技术规格
    └── README.md                # 子项目说明
```

---

## 2. 项目使用方式

### 环境要求

- Linux 宿主机（已配置 systemd-nspawn）
- Node.js 18+、npm
- 系统依赖：`debootstrap`、`quota`、`iptables`、`systemd-container`、`jq`、`rsync` 等（详见 `odc-cloud/README.md`）

### 本地开发

```bash
cd odc-cloud

# 安装依赖
npm install

# 配置开发环境变量
cp .env.development.example .env.development
# 编辑 JWT_SECRET、ADMIN_PASSWORD、INFRA_DIR 等

# 同时启动前后端（热重载）
npm run dev
```

- 前端开发服务器：Vite 默认端口（见终端输出）
- 后端 API：默认 `http://localhost:25172`（由 `.env.development` 中 `PORT` 决定）

### 登录与角色


| 角色                | 能力                                              |
| ----------------- | ----------------------------------------------- |
| **管理员** (`admin`) | 用户管理、批量创建、NAT 修复、系统配置、查看全部端口转发与日志、管理所有用户 ODC 环境 |
| **普通用户**          | 查看个人容器信息、管理个人端口转发、WebSSH 进入自己的容器                |


默认管理员账号在首次启动时由环境变量 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 初始化（开发示例见 `.env.development.example`）。

### 主要功能入口


| 页面   | 用途                                  |
| ---- | ----------------------------------- |
| 仪表盘  | 用户/容器概览、最近操作日志                      |
| 用户管理 | 创建/删除用户、修复 NAT、初始化/配置 ODC、启停 ODC 服务 |
| 端口转发 | 添加/删除宿主机到容器的端口映射                    |
| 终端   | 浏览器内 WebSSH 连接指定用户容器                |
| 日志   | 查看系统操作审计记录                          |
| 设置   | 修改系统配置项                             |


### ODC 环境相关

管理员在用户列表可：

1. **初始化 ODC 环境**：在容器内安装 Node/nvm、ODC CLI、agent 工具，同步 marketplace，写入 `settings.json`
2. **配置 ODC 环境**：更新企微、端口、默认 agent 等配置
3. **启停 ODC 服务**：通过 pm2 管理 `odc-server` 进程

ODC 服务运行状态与初始化状态由后台独立轮询，经 WebSocket `/ws/odc-status` 推送到前端，**不阻塞**用户列表等 REST API。

### 常用命令

```bash
# 仅构建
npm run build

# 构建后由后端托管前端静态资源并启动
npm run start

# 单独构建/启动
npm run build:backend
npm run build:frontend
npm run dev:backend
npm run dev:frontend
```

更完整的 API 说明见 `[odc-cloud/SPEC.md](odc-cloud/SPEC.md)`。

---

## 3. 项目部署方式

### 部署概览

生产环境典型布局：

1. 将 `infra/` 模板渲染为宿主机可执行脚本与配置
2. 配置 sudoers，允许后端服务用户无密码执行管理脚本
3. 构建并启动后端（可同时托管前端 `dist/`）
4. 或通过 Nginx 等反向代理分别部署前后端

### 第一步：部署基础设施脚本

`odc-cloud/infra/` 下为 `.tpl` 源文件，需部署到宿主机 `INFRA_DIR`（默认 `/workspace/infra`），并渲染为运行时文件名：


| 源文件                                   | 部署目标                              |
| ------------------------------------- | --------------------------------- |
| `scripts/manage-users.sh.tpl`         | `scripts/manage-users.sh`         |
| `scripts/manage-port-forward.sh.tpl`  | `scripts/manage-port-forward.sh`  |
| `scripts/manage-odc-env.sh.tpl`       | `scripts/manage-odc-env.sh`       |
| `nspawn/container.conf.tpl`           | `nspawn/container.conf`           |
| `nspawn/debootstrap-packages.txt.tpl` | `nspawn/debootstrap-packages.txt` |
| `nspawn/skel/.bashrc.tpl`             | `nspawn/skel/.bashrc`             |
| `nspawn/skel/.profile.tpl`            | `nspawn/skel/.profile`            |
| `sudoers/odc-cloud-admin.tpl`         | `/etc/sudoers.d/odc-cloud-admin`  |
| `odc/agent-installers.json`           | `odc/agent-installers.json`       |


```bash
# 示例：复制脚本并赋予执行权限
sudo install -m 755 odc-cloud/infra/scripts/manage-users.sh.tpl /workspace/infra/scripts/manage-users.sh
# … 其余文件同理，按实际渲染流程处理占位符
```

`odc-settings.json.example` 需放在后端可访问路径（或通过 `ODC_SETTINGS_TEMPLATE` 环境变量指定），供 ODC 初始化时作为配置模板。

`infra/odc/marketplace/` 为 ODC marketplace 资源目录，需按环境准备或挂载。

### 第二步：配置 sudo 权限

参考 `infra/sudoers/odc-cloud-admin.tpl`，将后端运行用户加入 sudoers，允许无密码执行三个管理脚本：

```bash
sudo visudo -cf /etc/sudoers.d/odc-cloud-admin
```

### 第三步：构建应用

```bash
cd odc-cloud
npm ci
npm run build
```

产物：

- `backend/dist/` — 后端可执行代码
- `frontend/dist/` — 前端静态资源

### 第四步：配置环境变量并启动后端

```bash
# 生产环境变量示例
export NODE_ENV=production
export PORT=25172
export JWT_SECRET=<强随机密钥>
export ADMIN_PASSWORD=<管理员初始密码>
export INFRA_DIR=/workspace/infra
export DB_PATH=/workspace/admin/data/admin.db
export WORKSPACE_DIR=/workspace/users
export FRONTEND_DIST=/path/to/odc-cloud/frontend/dist   # 由后端托管静态资源时设置
export CORS_ORIGIN=https://your-frontend-domain         # 前后端分离部署时设置
```

```bash
# 方式 A：后端同时提供 API 与前端静态文件
FRONTEND_DIST=./frontend/dist npm run start

# 方式 B：直接运行编译产物
node backend/dist/index.js
```

建议使用 systemd 管理后端进程，并配置日志轮转与自动重启。

### 第五步：前端独立部署（可选）

若前后端分离部署，将 `frontend/dist/` 发布到 Nginx/CDN，并在 `public/config.js`（或部署后的 `dist/config.js`）中配置 API 地址：

```javascript
window.ODC_CLOUD_API = {
  API_BASE: "https://api.example.com",
  WS_BASE: "wss://api.example.com"
};
```

同时确保后端 `CORS_ORIGIN` 允许前端域名，且反向代理支持 WebSocket 升级（`/ws/ssh`、`/ws/odc-status`）。

### 验证部署


| 检查项      | 方式                                                              |
| -------- | --------------------------------------------------------------- |
| API 健康   | `curl http://<host>:<port>/api/system/stats`（需登录 token）         |
| WebSSH   | 浏览器打开终端页，连接指定用户                                                 |
| ODC 状态推送 | 管理员登录后，用户列表 ODC 状态列应随后台轮询更新                                     |
| 脚本权限     | `sudo -n /workspace/infra/scripts/manage-users.sh list`（后端用户身份） |


### 相关文档

- 子项目说明：`[odc-cloud/README.md](odc-cloud/README.md)`
- 接口与数据模型：`[odc-cloud/SPEC.md](odc-cloud/SPEC.md)`
- 开发环境变量模板：`[odc-cloud/.env.development.example](odc-cloud/.env.development.example)`

