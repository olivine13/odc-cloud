import React, { useEffect, useState } from 'react';
import {
  Card,
  Row,
  Col,
  Statistic,
  Table,
  Tag,
  Space,
  Button,
  Input,
  Typography,
  Skeleton,
  Tooltip,
} from 'antd';
import {
  UserOutlined,
  CloudServerOutlined,
  ApiOutlined,
  DashboardOutlined,
  DesktopOutlined,
  InfoCircleOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import request from '@/api/request';
import OdcServerStatusCell from '@/components/OdcServerStatus';

const { Title } = Typography;

interface User {
  id: number;
  username: string;
  ssh_port: number;
  container_ip: string;
  status: string;
  disk_usage: string;
  role: string;
  created_at: string;
}

interface Stats {
  total_users: number;
  active_containers: number;
  total_port_forwards: number;
  host_ip: string;
  disk_total: string;
  disk_used: string;
  memory_total: string;
  memory_used: string;
}

interface LogEntry {
  id: number;
  username: string;
  action: string;
  target: string;
  details: string;
  status: string;
  created_at: string;
}

const Dashboard: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');

  const fetchData = async () => {
    setLoading(true);
    try {
      const statsRes: any = await request({ url: '/system/stats' });
      if (statsRes.code === 200) {
        setStats(statsRes.data);
      }

      const usersRes: any = await request({ url: '/users' });
      if (usersRes.code === 200) {
        setUsers(usersRes.data?.items || []);
      }

      const logsRes: any = await request({ url: '/system/logs', params: { limit: 10 } });
      if (logsRes.code === 200) {
        setLogs(logsRes.data?.items || []);
      }
    } catch (error) {
      // Error handled by interceptor
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const filteredUsers = users.filter(
    (u) =>
      u.username.toLowerCase().includes(searchText.toLowerCase()) ||
      u.container_ip?.includes(searchText)
  );

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
      case 'running':
        return 'success';
      case 'inactive':
      case 'stopped':
        return 'default';
      case 'error':
        return 'error';
      default:
        return 'processing';
    }
  };

  const userColumns = [
    {
      title: t('common.username'),
      dataIndex: 'username',
      key: 'username',
    },
    {
      title: t('dashboard.sshPort'),
      dataIndex: 'ssh_port',
      key: 'ssh_port',
    },
    {
      title: t('dashboard.containerIp'),
      dataIndex: 'container_ip',
      key: 'container_ip',
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => (
        <Tag color={getStatusColor(status)}>{status?.toUpperCase()}</Tag>
      ),
    },
    {
      title: t('odcServer.title'),
      key: 'odc_server_status',
      render: (_: unknown, record: User) => (
        <OdcServerStatusCell username={record.username} />
      ),
    },
    {
      title: t('dashboard.diskUsage'),
      dataIndex: 'disk_usage',
      key: 'disk_usage',
    },
    {
      title: t('common.actions'),
      key: 'actions',
      render: (_: any, record: User) => (
        <Space>
          <Tooltip title={t('dashboard.openTerminal')}>
            <Button
              type="primary"
              size="small"
              icon={<DesktopOutlined />}
              onClick={() => navigate(`/terminal/${record.username}`)}
            >
              {t('common.terminal')}
            </Button>
          </Tooltip>
          <Tooltip title={t('dashboard.viewDetails')}>
            <Button
              size="small"
              icon={<InfoCircleOutlined />}
              onClick={() => navigate('/users')}
            >
              {t('common.details')}
            </Button>
          </Tooltip>
        </Space>
      ),
    },
  ];

  const logColumns = [
    {
      title: t('dashboard.time'),
      dataIndex: 'created_at',
      key: 'created_at',
      render: (time: string) => new Date(time).toLocaleString(),
    },
    {
      title: t('dashboard.user'),
      dataIndex: 'username',
      key: 'username',
    },
    {
      title: t('dashboard.action'),
      dataIndex: 'action',
      key: 'action',
      render: (action: string) => <Tag color="blue">{action}</Tag>,
    },
    {
      title: t('dashboard.target'),
      dataIndex: 'target',
      key: 'target',
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => (
        <Tag color={status === 'success' ? 'success' : 'error'}>{status}</Tag>
      ),
    },
  ];

  return (
    <div>
      <Title level={4}>{t('dashboard.title')}</Title>

      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Skeleton loading={loading} paragraph={{ rows: 0 }}>
              <Statistic
                title={t('dashboard.totalUsers')}
                value={stats?.total_users || 0}
                prefix={<UserOutlined />}
                valueStyle={{ color: '#1890ff' }}
              />
            </Skeleton>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Skeleton loading={loading} paragraph={{ rows: 0 }}>
              <Statistic
                title={t('dashboard.runningContainers')}
                value={stats?.active_containers || 0}
                prefix={<CloudServerOutlined />}
                valueStyle={{ color: '#52c41a' }}
              />
            </Skeleton>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Skeleton loading={loading} paragraph={{ rows: 0 }}>
              <Statistic
                title={t('dashboard.activePortForwards')}
                value={stats?.total_port_forwards || 0}
                prefix={<ApiOutlined />}
                valueStyle={{ color: '#faad14' }}
              />
            </Skeleton>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card>
            <Skeleton loading={loading} paragraph={{ rows: 0 }}>
              <Statistic
                title={t('dashboard.hostIp')}
                value={stats?.host_ip || 'N/A'}
                prefix={<DashboardOutlined />}
                valueStyle={{ color: '#722ed1', fontSize: 20 }}
              />
            </Skeleton>
          </Card>
        </Col>
      </Row>

      <Card
        title={t('dashboard.userContainers')}
        style={{ marginBottom: 24 }}
        extra={
          <Input
            placeholder={t('dashboard.searchUsers')}
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 250 }}
            allowClear
          />
        }
      >
        <Table
          columns={userColumns}
          dataSource={filteredUsers}
          rowKey="id"
          loading={loading}
          pagination={{ pageSize: 10, showSizeChanger: true }}
          size="middle"
          scroll={{ x: true }}
        />
      </Card>

      <Card title={t('dashboard.recentLogs')}>
        <Table
          columns={logColumns}
          dataSource={logs}
          rowKey="id"
          loading={loading}
          pagination={{ pageSize: 5 }}
          size="small"
        />
      </Card>
    </div>
  );
};

export default Dashboard;
