import React, { useMemo } from 'react';
import { Layout, Breadcrumb, Dropdown, Button, Space, Avatar, Switch } from 'antd';
import {
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  UserOutlined,
  LogoutOutlined,
  SettingOutlined,
  MoonOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/stores/auth';

const { Header: AntHeader } = Layout;

interface HeaderProps {
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  darkMode: boolean;
  onDarkModeChange: (dark: boolean) => void;
}

const routeTitleKeys: Record<string, string> = {
  dashboard: 'menu.dashboard',
  users: 'menu.users',
  'port-forwards': 'menu.portForwards',
  terminal: 'menu.terminal',
  logs: 'menu.logs',
  settings: 'menu.settings',
};

const Header: React.FC<HeaderProps> = ({
  collapsed,
  onCollapse,
  darkMode,
  onDarkModeChange,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuthStore();

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const menuItems = [
    {
      key: 'profile',
      icon: <SettingOutlined />,
      label: t('header.profileSettings'),
    },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: t('header.logout'),
      danger: true,
    },
  ];

  const handleMenuClick = ({ key }: { key: string }) => {
    if (key === 'logout') {
      handleLogout();
    } else if (key === 'profile') {
      navigate('/settings');
    }
  };

  const pathSegments = location.pathname.split('/').filter(Boolean);
  const breadcrumbItems = useMemo(
    () => [
      { title: t('common.home'), path: '/dashboard' },
      ...pathSegments.map((segment, index) => {
        const path = '/' + pathSegments.slice(0, index + 1).join('/');
        const titleKey = routeTitleKeys[segment];
        return {
          title: titleKey ? t(titleKey) : segment,
          path,
        };
      }),
    ],
    [pathSegments, t]
  );

  return (
    <AntHeader
      style={{
        padding: '0 24px',
        background: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        position: 'sticky',
        top: 0,
        zIndex: 99,
        boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
      }}
    >
      <Space>
        <Button
          type="text"
          icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          onClick={() => onCollapse(!collapsed)}
          style={{ fontSize: 16, width: 64, height: 64 }}
        />
        <Breadcrumb
          items={breadcrumbItems.map((item, index) => ({
            title:
              index < breadcrumbItems.length - 1 ? (
                <a onClick={() => navigate(item.path)}>{item.title}</a>
              ) : (
                item.title
              ),
          }))}
        />
      </Space>

      <Space size={16}>
        <Switch
          checkedChildren={<MoonOutlined />}
          unCheckedChildren={<SunOutlined />}
          checked={darkMode}
          onChange={onDarkModeChange}
        />
        <Dropdown
          menu={{ items: menuItems, onClick: handleMenuClick }}
          placement="bottomRight"
        >
          <Space style={{ cursor: 'pointer' }}>
            <Avatar
              size="small"
              icon={<UserOutlined />}
              style={{ backgroundColor: '#1890ff' }}
            />
            <span style={{ fontSize: 14 }}>
              {user?.username || t('common.guest')}
            </span>
          </Space>
        </Dropdown>
      </Space>
    </AntHeader>
  );
};

export default Header;
