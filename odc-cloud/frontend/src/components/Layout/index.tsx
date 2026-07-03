import React, { useState } from 'react';
import { Layout } from 'antd';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import { OdcStatusProvider } from '@/contexts/OdcStatusContext';

const { Content } = Layout;

const MainLayout: React.FC = () => {
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  return (
    <OdcStatusProvider>
      <Layout style={{ minHeight: '100vh' }}>
      <Sidebar collapsed={collapsed} />
      <Layout
        style={{
          marginLeft: collapsed ? 80 : 200,
          transition: 'all 0.2s',
        }}
      >
        <Header
          collapsed={collapsed}
          onCollapse={setCollapsed}
          darkMode={darkMode}
          onDarkModeChange={setDarkMode}
        />
        <Content
          style={{
            margin: '24px 16px',
            padding: 24,
            minHeight: 280,
            background: darkMode ? '#141414' : '#f0f2f5',
            transition: 'all 0.2s',
          }}
        >
          <div
            style={{
              background: darkMode ? '#1f1f1f' : '#fff',
              padding: 24,
              borderRadius: 4,
              minHeight: 'calc(100vh - 184px)',
              transition: 'all 0.2s',
            }}
          >
            <Outlet />
          </div>
        </Content>
      </Layout>
      </Layout>
    </OdcStatusProvider>
  );
};

export default MainLayout;
