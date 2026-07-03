# Workspace Admin 后台管理系统 - 技术规格书

## 1. 项目概述

基于 systemd-nspawn 的多用户开发容器管理平台。提供 Web 界面来管理用户、容器、端口转发和 WebSSH 终端访问。

**运行环境**: 宿主机（Linux，systemd-nspawn 环境已配置）
**技术栈**: Node.js + TypeScript + Express + SQLite + React + Ant Design + xterm.js

---

## 2. 系统架构

```
┌─────────────────────────────────────────────────────┐
│                    开发者浏览器                        │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────┐  │
│  │  管理页面     │  │  端口转发页   │  │ WebSSH终端 │  │
│  └──────────────┘  └──────────────┘  └───────────┘  │
└─────────────────────────────────────────────────────┘
                        │
┌─────────────────────────────────────────────────────┐
│              Nginx / Express (静态文件)               │
│  ┌─────────────────────────────────────────────┐    │
│  │           Express API Server                 │    │
│  │  ┌─────────┐ ┌──────────┐ ┌──────────────┐  │    │
│  │  │ Auth    │ │ User     │ │ PortForward  │  │    │
│  │  │ Router  │ │ Router   │ │ Router       │  │    │
│  │  └─────────┘ └──────────┘ └──────────────┘  │    │
│  │  ┌─────────┐ ┌──────────┐ ┌──────────────┐  │    │
│  │  │ SSH     │ │ WS       │ │ System       │  │    │
│  │  │ Router  │ │ Router   │ │ Router       │  │    │
│  │  └─────────┘ └──────────┘ └──────────────┘  │    │
│  └─────────────────────────────────────────────┘    │
│  ┌──────────────┐  ┌─────────────────────────────┐   │
│  │  SQLite DB   │  │  Script Executor (sudo)     │   │
│  └──────────────┘  └─────────────────────────────┘   │
└─────────────────────────────────────────────────────┘
                        │
┌─────────────────────────────────────────────────────┐
│              宿主机系统层                              │
│  ┌──────────────────┐  ┌──────────────────────────┐ │
│  │ manage-users.sh  │  │ manage-port-forward.sh   │ │
│  └──────────────────┘  └──────────────────────────┘ │
│  ┌──────────────────┐  ┌──────────────────────────┐ │
│  │ systemd-nspawn   │  │ iptables                 │ │
│  └──────────────────┘  └──────────────────────────┘ │
└─────────────────────────────────────────────────────┘
```

---

## 3. 数据库设计 (SQLite)

### 3.1 用户表 (users)

```sql
CREATE TABLE users (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    username    TEXT NOT NULL UNIQUE,          -- 系统用户名
    password    TEXT NOT NULL,                 -- bcrypt 哈希
    role        TEXT NOT NULL DEFAULT 'user',  -- admin | user
    ssh_port    INTEGER,                       -- SSH 映射端口 (20000+UID)
    container_ip TEXT,                         -- 容器内网 IP
    status      TEXT DEFAULT 'active',         -- active | inactive
    disk_usage  TEXT,                          -- 磁盘使用量 (如 "2.3G")
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 3.2 端口转发表 (port_forwards)

```sql
CREATE TABLE port_forwards (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL,
    host_port       INTEGER NOT NULL,
    container_port  INTEGER NOT NULL,
    protocol        TEXT DEFAULT 'tcp',
    lan_ip          TEXT,
    description     TEXT,
    status          TEXT DEFAULT 'active',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
);
```

### 3.3 操作日志表 (operation_logs)

```sql
CREATE TABLE operation_logs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER,
    action      TEXT NOT NULL,
    target      TEXT,
    details     TEXT,
    status      TEXT DEFAULT 'success',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
);
```

### 3.4 系统配置表 (system_config)

```sql
CREATE TABLE system_config (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

**初始数据**:
- `key='admin_username', value='admin'`
- `key='ssh_port_base', value='20000'`
- `key='base_uid', value='2001'`

---

## 4. API 接口设计

### 4.1 认证模块 (Auth)

#### POST /api/auth/login
**Request:**
```json
{
  "username": "admin",
  "password": "123456"
}
```

**Response:**
```json
{
  "code": 200,
  "data": {
    "token": "jwt_token_here",
    "user": {
      "id": 1,
      "username": "admin",
      "role": "admin"
    }
  }
}
```

#### GET /api/auth/me
返回当前登录用户信息。

**Response:**
```json
{
  "code": 200,
  "data": {
    "id": 1,
    "username": "admin",
    "role": "admin"
  }
}
```

#### POST /api/auth/logout
清除登录状态。

### 4.2 用户管理模块 (Users) — Admin Only

#### GET /api/users
获取用户列表。

**Response:**
```json
{
  "code": 200,
  "data": {
    "items": [
      {
        "id": 1,
        "username": "alice",
        "role": "user",
        "ssh_port": 22005,
        "container_ip": "192.168.1.105",
        "status": "active",
        "disk_usage": "2.3G",
        "created_at": "2026-06-20T10:00:00Z"
      }
    ],
    "total": 10
  }
}
```

#### POST /api/users/create-stream
创建新用户（NDJSON 流式输出脚本 stdout/stderr，调用 manage-users.sh create）。

**Request:**
```json
{
  "username": "bob"
}
```

**Response:** `Content-Type: application/x-ndjson`

流式事件：`stdout` / `stderr` 文本块，结束时 `done`（含用户信息与 script_log）或 `error`。

**执行流程:**
1. 验证 username 格式（小写字母、数字、下划线，3-20位）
2. 检查 username 是否已存在（系统用户 + 数据库）
3. 执行 `sudo ./manage-users.sh create <username>`
4. 解析输出获取 UID、SSH 端口、容器 IP
5. 写入数据库 users 表
6. 流式返回脚本输出与最终结果

#### DELETE /api/users/:username
删除用户（调用 manage-users.sh delete）。

#### POST /api/users/:username/fix-nat
修复用户 NAT 规则。

#### GET /api/users/:username/info
获取用户容器详情。

**Response:**
```json
{
  "code": 200,
  "data": {
    "username": "alice",
    "machine": "dev-alice",
    "container_ip": "192.168.1.105",
    "ssh_port": 22005,
    "workspace": "/workspace/users/alice",
    "disk_usage": "2.3G",
    "container_status": "running",
    "ssh_command": "ssh -p 22005 alice@<host_ip>",
    "vscode_config": "HostName <host_ip>; Port 22005; User alice"
  }
}
```

#### POST /api/users/:username/odc-server/start-stream
启动用户 ODC 服务（NDJSON 流式，调用 manage-odc-env.sh start-odc）。

#### POST /api/users/:username/odc-server/stop-stream
停止用户 ODC 服务（NDJSON 流式，调用 manage-odc-env.sh stop-odc）。

#### GET /api/users/:username/odc-env
获取用户 ODC 环境初始化状态与配置。

#### POST /api/users/:username/odc-env/init-stream
初始化 ODC 环境（NDJSON 流式）。

#### POST /api/users/:username/odc-env/configure-stream
更新 ODC 环境配置（NDJSON 流式）。

### 4.3 端口转发模块 (Port Forward)

#### GET /api/port-forwards
获取端口转发列表。普通用户只能看自己的，管理员可以看全部。

**Response:**
```json
{
  "code": 200,
  "data": {
    "items": [
      {
        "id": 1,
        "username": "alice",
        "host_port": 23005,
        "container_port": 8080,
        "protocol": "tcp",
        "lan_ip": "10.17.0.62",
        "description": "Web 服务",
        "status": "active",
        "rule": "-A PREROUTING -i ens2f1 -p tcp --dport 23005 -m comment --comment nspawn-pf:dev-alice:23005:tcp -j DNAT --to-destination 192.168.1.105:8080"
      }
    ]
  }
}
```

#### POST /api/port-forwards
添加端口转发（调用 manage-port-forward.sh add）。

**Request:**
```json
{
  "username": "alice",
  "host_port": 23005,
  "container_port": 8080,
  "protocol": "tcp",
  "lan_ip": "10.17.0.62",
  "description": "Web 服务"
}
```

#### DELETE /api/port-forwards/:id
删除端口转发（调用 manage-port-forward.sh remove）。

### 4.4 SSH / WebSSH 模块

#### GET /api/ssh/config/:username
获取 SSH 连接配置。

**Response:**
```json
{
  "code": 200,
  "data": {
    "host": "127.0.0.1",
    "port": 22005,
    "username": "alice",
    "password": "123456"
  }
}
```

#### WebSocket /ws/ssh
WebSSH 终端连接。

**连接流程:**
1. 客户端通过 JWT token 认证（query parameter: `?token=xxx`）
2. 服务端验证 token 和权限
3. 建立 SSH 连接到容器（通过宿主机的 SSH 端口映射）
4. 通过 WebSocket 双向转发数据

**协议:**
- 客户端 → 服务端: 终端输入（键盘事件）
- 服务端 → 客户端: 终端输出 + 状态事件

**状态事件格式:**
```json
{"type": "status", "data": "connected"}
{"type": "status", "data": "disconnected"}
{"type": "error", "data": "Connection refused"}
{"type": "resize", "cols": 80, "rows": 24}
```

### 4.5 系统模块 (System)

#### GET /api/system/stats
获取系统统计信息。

**Response:**
```json
{
  "code": 200,
  "data": {
    "total_users": 10,
    "active_containers": 8,
    "total_port_forwards": 15,
    "host_ip": "10.17.0.62",
    "disk_total": "500G",
    "disk_used": "120G",
    "memory_total": "64G",
    "memory_used": "32G"
  }
}
```

#### GET /api/system/logs
获取操作日志（管理员）。

#### GET /api/system/config
获取系统配置。

#### PUT /api/system/config
更新系统配置。

---

## 5. 前端设计

### 5.1 页面结构

```
/                      → 登录页
/dashboard             → 仪表盘（默认首页）
/users                 → 用户管理（Admin）
/profile               → 个人信息
/port-forwards         → 端口转发管理
/terminal/:username    → WebSSH 终端
/system/logs           → 系统日志（Admin）
/system/settings       → 系统设置（Admin）
```

### 5.2 布局设计

**整体布局**:
- 左侧固定侧边栏（200px，可折叠）
- 顶部导航栏（64px，用户信息 + 面包屑）
- 主内容区（自适应）
- 主题：浅色为主，支持深色模式切换

**侧边栏菜单**:
```
📊 仪表盘
👤 用户管理      [admin only]
├─ 用户列表
└─ 批量创建
🔌 端口转发
├─ 我的转发
└─ 转发规则
🖥️ 终端
├─ 我的终端
└─ 终端历史
⚙️ 系统管理      [admin only]
├─ 系统日志
└─ 系统设置
```

### 5.3 主题配色

```css
:root {
  --primary-color: #1890ff;
  --success-color: #52c41a;
  --warning-color: #faad14;
  --error-color: #f5222d;
  --bg-primary: #f0f2f5;
  --bg-sidebar: #001529;
  --text-primary: #262626;
  --text-secondary: #595959;
  --border-color: #d9d9d9;
}
```

### 5.4 各页面详细设计

#### 登录页 (/)
- 居中的登录卡片
- 用户名 + 密码输入
- 背景：简洁的几何图案或纯色渐变
- Logo：Workspace Admin

#### 仪表盘 (/dashboard)
- 顶部统计卡片（4个）：总用户数、运行容器数、活跃转发数、系统负载
- 中间：用户容器状态列表（带搜索和分页）
- 底部：最近操作日志

#### 用户管理 (/users)
- 搜索栏 + 新建用户按钮
- 用户表格（用户名、SSH端口、容器IP、状态、磁盘使用、操作）
- 操作列：查看详情、删除、修复NAT、打开终端
- 新建用户弹窗：输入用户名 → 确认 → 显示密码和连接信息
- 批量创建：支持输入多个用户名（逗号分隔）

#### 端口转发 (/port-forwards)
- 添加转发按钮
- 转发规则表格（宿主机端口、容器端口、协议、目标IP、描述、操作）
- 添加弹窗：宿主机端口、容器端口、协议、描述
- 操作列：删除、复制命令

#### WebSSH 终端 (/terminal/:username)
- 全屏终端界面
- 顶部工具栏：连接信息、断开、重启连接
- 主体：xterm.js 终端
- 底部：状态栏（连接状态、终端尺寸）
- 支持多标签（多个用户的终端）

---

## 6. 安全设计

### 6.1 认证
- JWT Token，有效期 24 小时
- 密码使用 bcrypt 哈希存储
- 初始管理员: admin / 123456

### 6.2 授权
- Role-based access control (RBAC)
- admin: 所有权限
- user: 只能操作自己的端口转发和终端

### 6.3 命令执行安全
- 所有脚本执行使用绝对路径
- 用户名参数校验（仅允许 a-z, 0-9, _ ）
- 端口号范围校验（1-65535）
- 使用 sudo 配合特定权限配置

### 6.4 WebSocket 安全
- Token 认证通过 query parameter
- 用户只能连接自己的容器（admin 除外）
- 连接超时断开

---

## 7. 项目文件结构

```
workspace-admin/
├── infra/                          # 基础设施脚本（已还原）
│   ├── nspawn/
│   │   ├── container.conf
│   │   ├── debootstrap-packages.txt
│   │   └── skel/
│   └── scripts/
│       ├── manage-users.sh
│       └── manage-port-forward.sh
├── backend/                        # 后端服务
│   ├── src/
│   │   ├── index.ts               # 入口
│   │   ├── app.ts                 # Express 应用
│   │   ├── config/
│   │   │   └── index.ts           # 配置
│   │   ├── database/
│   │   │   └── index.ts           # SQLite 连接和初始化
│   │   ├── middleware/
│   │   │   ├── auth.ts            # JWT 认证
│   │   │   ├── rbac.ts            # 权限控制
│   │   │   └── error.ts           # 错误处理
│   │   ├── routes/
│   │   │   ├── auth.ts
│   │   │   ├── users.ts
│   │   │   ├── port-forwards.ts
│   │   │   ├── ssh.ts
│   │   │   └── system.ts
│   │   ├── services/
│   │   │   ├── script-executor.ts # 脚本执行
│   │   │   ├── container-info.ts  # 容器信息获取
│   │   │   └── ssh-session.ts    # SSH 会话管理
│   │   └── types/
│   │       └── index.ts
│   ├── package.json
│   └── tsconfig.json
├── frontend/                       # 前端应用
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx
│   │   ├── api/
│   │   │   └── request.ts         # axios 封装
│   │   ├── components/
│   │   │   ├── Layout/
│   │   │   │   ├── Sidebar.tsx
│   │   │   │   ├── Header.tsx
│   │   │   │   └── index.tsx
│   │   │   ├── Terminal/
│   │   │   │   └── XTerminal.tsx
│   │   │   └── common/
│   │   ├── pages/
│   │   │   ├── Login/
│   │   │   ├── Dashboard/
│   │   │   ├── Users/
│   │   │   ├── PortForwards/
│   │   │   ├── Terminal/
│   │   │   ├── Logs/
│   │   │   └── Settings/
│   │   ├── stores/
│   │   │   └── auth.ts            # zustand 状态管理
│   │   ├── router/
│   │   │   └── index.tsx
│   │   └── styles/
│   ├── package.json
│   └── vite.config.ts
└── SPEC.md
```

---

## 8. 环境配置

### 8.1 后端 .env
```
PORT=3000
NODE_ENV=production
JWT_SECRET=workspace-admin-secret-key-change-in-production
ADMIN_USERNAME=admin
ADMIN_PASSWORD=123456
INFRA_DIR=/workspace/infra
DB_PATH=/workspace/admin/data/admin.db
```

### 8.2 前端配置
- API 基础路径: `/api`
- WebSocket 路径: `/ws/ssh`
- 构建输出: `dist/`

---

## 9. 扩展性设计

### 9.1 模块化路由
每个功能模块独立路由文件，易于添加新模块。

### 9.2 插件式脚本执行
ScriptExecutor 服务抽象脚本调用，支持未来添加新脚本。

### 9.3 数据库迁移
支持版本化的数据库迁移脚本。

### 9.4 未来可扩展功能
- 容器快照/备份
- 资源监控（CPU/内存/磁盘实时图表）
- 文件管理器（Web 文件浏览器）
- 多宿主机管理
- API Token 机制（供 CI/CD 调用）

---

## 10. 部署方式

### 10.1 Systemd 服务
```ini
[Unit]
Description=Workspace Admin Panel
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/workspace/admin
Environment=NODE_ENV=production
Environment=PORT=3000
ExecStart=/usr/bin/node backend/dist/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

### 10.2 Nginx 反向代理（可选）
```nginx
server {
    listen 80;
    server_name workspace.local;
    
    location / {
        root /workspace/admin/frontend/dist;
        try_files $uri $uri/ /index.html;
    }
    
    location /api {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
    }
    
    location /ws/ssh {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```
