import React, { useEffect, useMemo } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { ConfigProvider, App as AntApp } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import { useTranslation } from 'react-i18next';
import { themeConfig } from '@/styles/theme';
import { useAuthStore } from '@/stores/auth';
import MainLayout from '@/components/Layout';
import Login from '@/pages/Login';
import Dashboard from '@/pages/Dashboard';
import Users from '@/pages/Users';
import PortForwards from '@/pages/PortForwards';
import TerminalPage from '@/pages/Terminal';
import Logs from '@/pages/Logs';
import Settings from '@/pages/Settings';

const antdLocaleMap = {
  'zh-CN': zhCN,
  'en-US': enUS,
} as const;

// Route guard component
const RouteGuard: React.FC<{ children: React.ReactNode; requireAdmin?: boolean }> = ({
  children,
  requireAdmin = false,
}) => {
  const { t } = useTranslation();
  const { isLoggedIn, isAdmin } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!isLoggedIn) {
      navigate('/', { replace: true });
    } else if (requireAdmin && !isAdmin) {
      navigate('/dashboard', { replace: true });
    }
  }, [isLoggedIn, isAdmin, navigate, location]);

  if (!isLoggedIn) {
    return null;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div style={{ padding: 48, textAlign: 'center' }}>
        <h2>{t('route.forbidden')}</h2>
        <p>{t('route.forbiddenDesc')}</p>
      </div>
    );
  }

  return <>{children}</>;
};

const AppRouter: React.FC = () => {
  const { i18n } = useTranslation();
  const { init } = useAuthStore();

  const antdLocale = useMemo(
    () => antdLocaleMap[i18n.language as keyof typeof antdLocaleMap] || zhCN,
    [i18n.language]
  );

  useEffect(() => {
    init();
  }, [init]);

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <ConfigProvider locale={antdLocale} theme={themeConfig}>
        <AntApp>
          <Routes>
            <Route path="/" element={<Login />} />
            <Route
              element={
                <RouteGuard>
                  <MainLayout />
                </RouteGuard>
              }
            >
              <Route path="/dashboard" element={<Dashboard />} />
              <Route
                path="/users"
                element={
                  <RouteGuard requireAdmin>
                    <Users />
                  </RouteGuard>
                }
              />
              <Route path="/port-forwards" element={<PortForwards />} />
              <Route path="/terminal" element={<TerminalPage />} />
              <Route path="/terminal/:username" element={<TerminalPage />} />
              <Route
                path="/logs"
                element={
                  <RouteGuard requireAdmin>
                    <Logs />
                  </RouteGuard>
                }
              />
              <Route
                path="/settings"
                element={
                  <RouteGuard requireAdmin>
                    <Settings />
                  </RouteGuard>
                }
              />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </AntApp>
      </ConfigProvider>
    </BrowserRouter>
  );
};

export default AppRouter;
