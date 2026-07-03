import React, { useState, useEffect, useMemo } from 'react';
import {
  Card,
  Table,
  Input,
  Select,
  DatePicker,
  Space,
  Tag,
  Typography,
  Button,
} from 'antd';
import { FileTextOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import { useTranslation } from 'react-i18next';
import request from '@/api/request';

const { Title } = Typography;
const { RangePicker } = DatePicker;

interface LogEntry {
  id: number;
  user_id: number;
  username: string;
  action: string;
  target: string;
  details: string;
  status: string;
  created_at: string;
}

const Logs: React.FC = () => {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('');
  const [userFilter, setUserFilter] = useState<string>('');
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);

  const actionOptions = useMemo(
    () => [
      { value: '', label: t('logs.allActions') },
      { value: 'login', label: t('logs.login') },
      { value: 'logout', label: t('logs.logout') },
      { value: 'create_user', label: t('logs.createUser') },
      { value: 'delete_user', label: t('logs.deleteUser') },
      { value: 'create_forward', label: t('logs.createForward') },
      { value: 'delete_forward', label: t('logs.deleteForward') },
      { value: 'fix_nat', label: t('logs.fixNat') },
      { value: 'update_config', label: t('logs.updateConfig') },
    ],
    [t]
  );

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = {};
      if (actionFilter) params.action = actionFilter;
      if (userFilter) params.user = userFilter;
      if (dateRange && dateRange[0] && dateRange[1]) {
        params.start_date = dateRange[0].format('YYYY-MM-DD');
        params.end_date = dateRange[1].format('YYYY-MM-DD');
      }

      const res: any = await request({ url: '/system/logs', params });
      if (res.code === 200) {
        setLogs(res.data?.items || []);
      }
    } catch (error) {
      // Error handled by interceptor
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const handleRefresh = () => {
    fetchLogs();
  };

  const filteredLogs = logs.filter((log) => {
    if (searchText) {
      const search = searchText.toLowerCase();
      return (
        log.username?.toLowerCase().includes(search) ||
        log.target?.toLowerCase().includes(search) ||
        log.details?.toLowerCase().includes(search) ||
        log.action?.toLowerCase().includes(search)
      );
    }
    return true;
  });

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'success':
        return 'success';
      case 'failed':
        return 'error';
      case 'warning':
        return 'warning';
      default:
        return 'default';
    }
  };

  const columns = [
    {
      title: 'ID',
      dataIndex: 'id',
      key: 'id',
      width: 60,
    },
    {
      title: t('logs.time'),
      dataIndex: 'created_at',
      key: 'created_at',
      width: 180,
      render: (time: string) => new Date(time).toLocaleString(),
      sorter: (a: LogEntry, b: LogEntry) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    },
    {
      title: t('logs.user'),
      dataIndex: 'username',
      key: 'username',
      width: 120,
    },
    {
      title: t('logs.action'),
      dataIndex: 'action',
      key: 'action',
      width: 150,
      render: (action: string) => <Tag color="blue">{action}</Tag>,
      filters: actionOptions
        .filter((o) => o.value)
        .map((o) => ({ text: o.label, value: o.value })),
      onFilter: (value: any, record: LogEntry) => record.action === value,
    },
    {
      title: t('dashboard.target'),
      dataIndex: 'target',
      key: 'target',
      ellipsis: true,
    },
    {
      title: t('logs.details'),
      dataIndex: 'details',
      key: 'details',
      ellipsis: true,
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: string) => (
        <Tag color={getStatusColor(status)}>{status?.toUpperCase()}</Tag>
      ),
    },
  ];

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 24,
        }}
      >
        <Title level={4} style={{ margin: 0 }}>
          <FileTextOutlined /> {t('logs.title')}
        </Title>
        <Button icon={<ReloadOutlined />} onClick={handleRefresh} loading={loading}>
          {t('common.refresh')}
        </Button>
      </div>

      <Card style={{ marginBottom: 16 }}>
        <Space wrap>
          <Input
            placeholder={t('logs.search')}
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 200 }}
            allowClear
          />
          <Select
            placeholder={t('logs.action')}
            value={actionFilter || undefined}
            onChange={setActionFilter}
            style={{ width: 150 }}
            allowClear
            options={actionOptions}
          />
          <Input
            placeholder={t('logs.user')}
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            style={{ width: 150 }}
            allowClear
          />
          <RangePicker onChange={(dates) => setDateRange(dates)} style={{ width: 250 }} />
          <Button type="primary" onClick={fetchLogs}>
            {t('common.filter')}
          </Button>
        </Space>
      </Card>

      <Table
        columns={columns}
        dataSource={filteredLogs}
        rowKey="id"
        loading={loading}
        pagination={{
          pageSize: 20,
          showSizeChanger: true,
          pageSizeOptions: ['10', '20', '50', '100'],
        }}
        size="small"
        scroll={{ x: true }}
      />
    </div>
  );
};

export default Logs;
