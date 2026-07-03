import React, { useState, useCallback, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card,
  Button,
  Space,
  Tag,
  Typography,
  Select,
  Tooltip,
  message,
} from 'antd';
import {
  DesktopOutlined,
  DisconnectOutlined,
  ClearOutlined,
  ReloadOutlined,
  ArrowLeftOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import XTerminal from '@/components/Terminal/XTerminal';
import { useAuthStore } from '@/stores/auth';
import request from '@/api/request';

const { Text } = Typography;

const TerminalPage: React.FC = () => {
  const { t } = useTranslation();
  const { username } = useParams<{ username?: string }>();
  const navigate = useNavigate();
  const { user, token } = useAuthStore();
  const [currentUsername, setCurrentUsername] = useState(username || user?.username || '');
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>(
    'disconnected'
  );
  const [statusMsg, setStatusMsg] = useState('');
  const [users, setUsers] = useState<Array<{ username: string; ssh_port: number }>>([]);
  const [terminalKey, setTerminalKey] = useState(0);

  const effectiveToken = token || localStorage.getItem('token') || '';

  const fetchUsers = useCallback(async () => {
    try {
      const res: any = await request({ url: '/users' });
      if (res.code === 200) {
        setUsers(
          (res.data?.items || []).map((u: any) => ({
            username: u.username,
            ssh_port: u.ssh_port,
          }))
        );
      }
    } catch (error) {
      // Error handled by interceptor
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useEffect(() => {
    if (username) {
      setCurrentUsername(username);
      setTerminalKey((k) => k + 1);
    }
  }, [username]);

  const handleStatusChange = useCallback(
    (newStatus: 'connecting' | 'connected' | 'disconnected' | 'error', msg?: string) => {
      setStatus(newStatus);
      setStatusMsg(msg || '');
    },
    []
  );

  const handleUsernameChange = (value: string) => {
    setCurrentUsername(value);
    setTerminalKey((k) => k + 1);
    navigate(`/terminal/${value}`);
  };

  const handleConnect = () => {
    setTerminalKey((k) => k + 1);
  };

  const handleDisconnect = () => {
    setStatus('disconnected');
    setTerminalKey((k) => k + 1);
  };

  const handleClear = () => {
    message.info(t('terminal.cleared'));
    setTerminalKey((k) => k + 1);
  };

  const getStatusColor = () => {
    switch (status) {
      case 'connected':
        return 'success';
      case 'connecting':
        return 'processing';
      case 'disconnected':
        return 'default';
      case 'error':
        return 'error';
      default:
        return 'default';
    }
  };

  const renderStatusText = () => {
    switch (status) {
      case 'connected':
        return t('terminal.connected');
      case 'connecting':
        return t('terminal.connecting');
      case 'disconnected':
        return t('terminal.disconnected');
      case 'error':
        return t('terminal.error', { msg: statusMsg });
      default:
        return '';
    }
  };

  return (
    <div style={{ height: 'calc(100vh - 140px)', display: 'flex', flexDirection: 'column' }}>
      <Card size="small" style={{ marginBottom: 16 }} styles={{ body: { padding: '8px 16px' } }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <Space>
            <Button icon={<ArrowLeftOutlined />} size="small" onClick={() => navigate('/dashboard')}>
              {t('common.back')}
            </Button>
            <Text strong>
              <DesktopOutlined /> {t('terminal.title')}
            </Text>
            <Select
              size="small"
              value={currentUsername}
              onChange={handleUsernameChange}
              style={{ width: 180 }}
              placeholder={t('terminal.selectUser')}
              showSearch
              optionFilterProp="children"
            >
              {users.map((u) => (
                <Select.Option key={u.username} value={u.username}>
                  {u.username} (:{u.ssh_port})
                </Select.Option>
              ))}
            </Select>
          </Space>

          <Space>
            <Tag color={getStatusColor()}>{renderStatusText()}</Tag>
            <Tooltip title={t('terminal.connectTooltip')}>
              <Button
                type="primary"
                size="small"
                icon={<ReloadOutlined />}
                onClick={handleConnect}
                disabled={status === 'connected'}
              >
                {t('common.connect')}
              </Button>
            </Tooltip>
            <Tooltip title={t('terminal.disconnectTooltip')}>
              <Button
                size="small"
                icon={<DisconnectOutlined />}
                onClick={handleDisconnect}
                disabled={status !== 'connected'}
                danger
              >
                {t('common.disconnect')}
              </Button>
            </Tooltip>
            <Tooltip title={t('terminal.clearTooltip')}>
              <Button size="small" icon={<ClearOutlined />} onClick={handleClear}>
                {t('common.clear')}
              </Button>
            </Tooltip>
          </Space>
        </div>
      </Card>

      <div style={{ flex: 1, minHeight: 0 }}>
        {currentUsername ? (
          <XTerminal
            key={terminalKey}
            username={currentUsername}
            token={effectiveToken}
            onStatusChange={handleStatusChange}
          />
        ) : (
          <div
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: '#000',
              borderRadius: 4,
              color: '#0f0',
            }}
          >
            {t('terminal.selectUserHint')}
          </div>
        )}
      </div>
    </div>
  );
};

export default TerminalPage;
