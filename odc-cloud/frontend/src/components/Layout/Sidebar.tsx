import React from 'react';
import { Layout, Menu } from 'antd';
import {
  DashboardOutlined,
  UserOutlined,
  ApiOutlined,
  DesktopOutlined,
  SettingOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/stores/auth';

const { Sider } = Layout;

interface SidebarProps {
  collapsed: boolean;
}

const Sidebar: React.FC<SidebarProps> = ({ collapsed }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin } = useAuthStore();

  const menuItems = [
    {
      key: '/dashboard',
      icon: <DashboardOutlined />,
      label: t('menu.dashboard'),
      path: '/dashboard',
      adminOnly: false,
    },
    {
      key: '/users',
      icon: <UserOutlined />,
      label: t('menu.users'),
      path: '/users',
      adminOnly: true,
    },
    {
      key: '/port-forwards',
      icon: <ApiOutlined />,
      label: t('menu.portForwards'),
      path: '/port-forwards',
      adminOnly: false,
    },
    {
      key: '/terminal',
      icon: <DesktopOutlined />,
      label: t('menu.terminal'),
      path: '/terminal',
      adminOnly: false,
    },
    {
      key: '/logs',
      icon: <FileTextOutlined />,
      label: t('menu.logs'),
      path: '/logs',
      adminOnly: true,
    },
    {
      key: '/settings',
      icon: <SettingOutlined />,
      label: t('menu.settings'),
      path: '/settings',
      adminOnly: true,
    },
  ];

  const filteredItems = menuItems.filter((item) => !item.adminOnly || isAdmin);

  const handleMenuClick = (key: string) => {
    const item = menuItems.find((m) => m.key === key);
    if (item) {
      navigate(item.path);
    }
  };

  const currentKey = filteredItems.find((item) =>
    location.pathname.startsWith(item.key)
  )?.key;

  return (
    <Sider
      trigger={null}
      collapsible
      collapsed={collapsed}
      theme="dark"
      style={{
        background: '#001529',
        minHeight: '100vh',
        position: 'fixed',
        left: 0,
        top: 0,
        bottom: 0,
        zIndex: 100,
      }}
      width={200}
    >
      <div
        style={{
          height: 64,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#fff',
          fontSize: collapsed ? 14 : 18,
          fontWeight: 'bold',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          padding: '0 16px',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
      >
        {collapsed ? t('common.appShortName') : t('common.appName')}
      </div>
      <Menu
        theme="dark"
        mode="inline"
        selectedKeys={currentKey ? [currentKey] : []}
        onClick={({ key }) => handleMenuClick(key)}
        style={{ background: '#001529', borderRight: 0 }}
        items={filteredItems.map((item) => ({
          key: item.key,
          icon: item.icon,
          label: item.label,
        }))}
      />
    </Sider>
  );
};

export default Sidebar;
