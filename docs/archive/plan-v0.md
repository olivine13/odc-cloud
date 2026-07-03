# Workspace 后台管理系统 - 执行计划

## 项目概述
基于 systemd-nspawn 的多用户开发容器管理平台。宿主机运行管理界面，管理员可创建用户（自动分配容器），普通用户可管理端口转发和通过 WebSSH 操作容器。

## Stage 1: 基础设施还原
- 创建目录结构 `/workspace/infra/...`
- 写入 manage-users.sh、manage-port-forward.sh、配置文件
- 确保脚本可执行

## Stage 2: 后端开发 (NodeJS + TypeScript)
- **技术栈**: Express + TypeScript + SQLite + JWT + node-ssh2 + ws
- **模块**:
  - 认证模块（初始管理员 admin/123456）
  - 用户管理模块（调用 manage-users.sh）
  - 容器信息模块（读取容器状态、IP、端口）
  - 端口转发模块（调用 manage-port-forward.sh）
  - WebSSH 模块（websocket + ssh2 代理）
- **安全性**: sudo 权限控制、命令注入防护、JWT 认证

## Stage 3: 前端开发 (React + TypeScript + Ant Design)
- **布局**: 侧边栏 + 顶部栏 + 内容区的主流后台布局
- **页面**:
  - 登录页
  - 仪表盘（容器状态概览）
  - 用户管理页（管理员 only）
  - 容器信息页（SSH信息、基本配置）
  - 端口转发管理页
  - WebSSH 终端页（xterm.js）
- **特性**: 响应式、深色模式支持、路由权限控制

## Stage 4: 集成与部署
- 后端服务 systemd 配置
- 前端构建配置
- 整合启动脚本
