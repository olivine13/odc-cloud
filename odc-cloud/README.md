# ODC Cloud - 开发容器管理平台

基于 systemd-nspawn 的多用户开发容器管理后台系统（前后端分离架构）。提供 Web 界面管理用户、容器、端口转发和 WebSSH 终端访问。

## 系统架构（前后端分离）

```
  React 前端           CORS/HTTP          Express 后端
 (Ant Design)  ←──────────────────→    (API Only)
                                                ↓
                                         SQLite 数据库
                                                ↓
                              manage-users.sh / manage-port-forward.sh
                                                ↓
                                       systemd-nspawn 容器
```

## 功能特性

### 管理员功能
- 创建/删除用户（自动创建 nspawn 容器）
- 批量创建用户
- 查看所有用户的容器状态
- 修复用户 NAT 规则
- 系统日志查看
- 系统配置管理

### 普通用户功能
- 查看个人容器信息（SSH 端口、容器 IP、连接方式）
- 管理个人端口转发规则
- WebSSH 终端访问容器
- VS Code Remote SSH 配置

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React 19 + TypeScript + Vite + Ant Design 5 + xterm.js |
| 后端 | Node.js + Express + TypeScript + better-sqlite3 |
| 实时通信 | WebSocket + ssh2（终端代理）|
| 基础设施 | bash + systemd-nspawn + iptables DNAT |

## 快速开始

### 1. 环境要求

```bash
# Ubuntu/Debian
sudo apt-get update
sudo apt-get install -y debootstrap quota iptables systemd-container nodejs npm
```

### 2. 后端部署

```bash
cd /workspace/odc-cloud/backend

# 安装依赖
npm install --production

# 配置环境变量
cat > .env << 'EOF'
PORT=3000
JWT_SECRET=your-random-secret-key
ADMIN_PASSWORD=123456
INFRA_DIR=/workspace/infra
CORS_ORIGIN=*
EOF

# 启动
node dist/index.js
```

### 3. 前端部署

```bash
cd /workspace/odc-cloud/frontend

# 安装依赖
npm install

# 配置 API 地址（指向你的后端服务）
cat > public/config.js << 'EOF'
window.ODC_CLOUD_API = {
  API_BASE: "http://your-backend-host:3000",
  WS_BASE: "ws://your-backend-host:3000"
};
EOF

# 构建
npm run build

# 部署 dist/ 目录到任意静态服务器
# 如 nginx / CDN / GitHub Pages
```

### 4. 访问

- 前端：`http://<前端IP>:8080`
- 后端 API：`http://<后端IP>:3000/api/...`
- WebSocket：`ws://<后端IP>:3000/ws/ssh`

默认管理员账号：
- 用户名: `admin`
- 密码: `123456`

## 前端预览

前端已部署至 **https://g6hqfzjyach54.ok.kimi.link**（静态预览，API 需本地后端支持）

## API 接口

### 认证
| 方法 | 路径 | 说明 |
|------|------|------|
| POST | /api/auth/login | 登录 |
| GET | /api/auth/me | 获取当前用户 |
| POST | /api/auth/logout | 登出 |

### 用户管理（管理员）
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/users | 用户列表 |
| POST | /api/users | 创建用户 |
| DELETE | /api/users/:username | 删除用户 |
| GET | /api/users/:username/info | 用户详情 |
| POST | /api/users/:username/fix-nat | 修复NAT |

### 端口转发
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/port-forwards | 转发列表 |
| POST | /api/port-forwards | 添加转发 |
| DELETE | /api/port-forwards/:id | 删除转发 |

### 系统
| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/system/stats | 系统统计 |
| GET | /api/system/logs | 操作日志 |

### WebSocket
| 路径 | 说明 |
|------|------|
| /ws/ssh?token=xxx&username=xxx | WebSSH 终端 |

## 项目结构

```
odc-cloud/
├── infra/                    # 基础设施脚本
│   ├── nspawn/              # nspawn 配置
│   └── scripts/             # manage-users.sh / manage-port-forward.sh
├── backend/                 # 后端服务（纯 API）
│   ├── dist/                # 编译后的 JavaScript
│   └── src/                 # TypeScript 源码
├── frontend/                # 前端应用（独立部署）
│   ├── dist/                # 构建产物
│   └── src/                 # React 源码
├── .env                     # 环境变量配置
├── start.sh                 # 启动脚本
└── README.md
```

## 前后端分离说明

- 前端通过 `config.js` 运行时配置 API 地址：`window.ODC_CLOUD_API.API_BASE`
- 后端通过 `CORS_ORIGIN` 环境变量控制跨域
- WebSocket 连接同样使用 `window.ODC_CLOUD_API.WS_BASE`
- 部署时可独立更新前后端，互不影响
