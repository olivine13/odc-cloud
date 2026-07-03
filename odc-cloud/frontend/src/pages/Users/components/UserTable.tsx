import React from 'react';
import { Button, Popconfirm, Space, Table, Tag, Tooltip } from 'antd';
import {
  CloudOutlined,
  DeleteOutlined,
  DesktopOutlined,
  InfoCircleOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import type { OdcServerAction } from '@/api/odc-server-stream';
import OdcServerStatusCell from '@/components/OdcServerStatus';
import type { User } from '../types';
import { getStatusColor } from '../utils';

interface UserTableProps {
  users: User[];
  loading: boolean;
  isOdcInitialized: (user: User) => boolean;
  onViewDetail: (username: string) => void;
  onOpenTerminal: (username: string) => void;
  onFixNat: (username: string) => void;
  onOpenOdcModal: (user: User) => void;
  onDelete: (username: string) => void;
  onToggleOdcServer: (username: string, action: OdcServerAction) => void;
}

const UserTable: React.FC<UserTableProps> = ({
  users,
  loading,
  isOdcInitialized,
  onViewDetail,
  onOpenTerminal,
  onFixNat,
  onOpenOdcModal,
  onDelete,
  onToggleOdcServer,
}) => {
  const { t } = useTranslation();

  const columns = [
    {
      title: t('common.username'),
      dataIndex: 'username',
      key: 'username',
      sorter: (a: User, b: User) => a.username.localeCompare(b.username),
    },
    {
      title: t('users.sshPort'),
      dataIndex: 'ssh_port',
      key: 'ssh_port',
    },
    {
      title: t('users.containerIp'),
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
        <OdcServerStatusCell
          username={record.username}
          onToggleServer={onToggleOdcServer}
        />
      ),
    },
    {
      title: t('users.diskUsage'),
      dataIndex: 'disk_usage',
      key: 'disk_usage',
    },
    {
      title: t('users.createdAt'),
      dataIndex: 'created_at',
      key: 'created_at',
      render: (time: string) => new Date(time).toLocaleDateString(),
    },
    {
      title: t('common.actions'),
      key: 'actions',
      render: (_: unknown, record: User) => (
        <Space>
          <Tooltip title={t('dashboard.viewDetails')}>
            <Button
              icon={<InfoCircleOutlined />}
              size="small"
              onClick={() => onViewDetail(record.username)}
            />
          </Tooltip>
          <Tooltip title={t('dashboard.openTerminal')}>
            <Button
              type="primary"
              icon={<DesktopOutlined />}
              size="small"
              onClick={() => onOpenTerminal(record.username)}
            />
          </Tooltip>
          <Tooltip title={t('users.fixNat')}>
            <Button
              icon={<ToolOutlined />}
              size="small"
              onClick={() => onFixNat(record.username)}
            />
          </Tooltip>
          <Tooltip
            title={
              isOdcInitialized(record)
                ? t('users.configureOdcEnv')
                : t('users.initOdcEnv')
            }
          >
            <Button
              icon={<CloudOutlined />}
              size="small"
              onClick={() => onOpenOdcModal(record)}
            />
          </Tooltip>
          <Popconfirm
            title={t('users.deleteUser')}
            description={t('users.deleteConfirm', { username: record.username })}
            onConfirm={() => onDelete(record.username)}
            okText={t('common.yes')}
            cancelText={t('common.no')}
          >
            <Button danger icon={<DeleteOutlined />} size="small" />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Table
      columns={columns}
      dataSource={users}
      rowKey="id"
      loading={loading}
      pagination={{ pageSize: 10, showSizeChanger: true }}
      size="middle"
      scroll={{ x: true }}
    />
  );
};

export default UserTable;
