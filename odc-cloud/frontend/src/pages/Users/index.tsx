import React, { useState } from 'react';
import { Button, Form, Input, Space, Typography, message } from 'antd';
import { PlusOutlined, SearchOutlined, UserAddOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import request from '@/api/request';
import type { OdcEnvFormPayload } from '@/api/odc-env-stream';
import { useOdcStatusReader } from '@/contexts/OdcStatusContext';
import { useUsersList } from './hooks/useUsersList';
import { useTaskLog } from './hooks/useTaskLog';
import type { User, UserInfo } from './types';
import UserTable from './components/UserTable';
import TaskLogPanel from './components/TaskLogPanel';
import CreateUserModal from './components/CreateUserModal';
import BatchCreateModal from './components/BatchCreateModal';
import UserDetailModal from './components/UserDetailModal';
import OdcEnvModal from './components/OdcEnvModal';

const { Title } = Typography;

const Users: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { users, loading, fetchUsers } = useUsersList();
  const taskLog = useTaskLog(fetchUsers);
  const getOdcStatus = useOdcStatusReader();

  const [searchText, setSearchText] = useState('');
  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [batchModalVisible, setBatchModalVisible] = useState(false);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserInfo | null>(null);
  const [odcModalVisible, setOdcModalVisible] = useState(false);
  const [odcModalLoading, setOdcModalLoading] = useState(false);
  const [odcMode, setOdcMode] = useState<'init' | 'configure'>('init');
  const [odcTargetUsername, setOdcTargetUsername] = useState('');
  const [odcInitByUser, setOdcInitByUser] = useState<Record<string, boolean>>({});

  const [form] = Form.useForm();
  const [batchForm] = Form.useForm();
  const [odcForm] = Form.useForm();

  const filteredUsers = users.filter(
    (u) =>
      u.username.toLowerCase().includes(searchText.toLowerCase()) ||
      u.container_ip?.includes(searchText)
  );

  const handleCreate = (values: { username: string }) => {
    setCreateModalVisible(false);
    form.resetFields();
    void taskLog.runSingleCreateTask(values.username);
  };

  const handleBatchCreate = (values: { usernames: string }) => {
    const names = values.usernames
      .split(/[\n,]+/)
      .map((n) => n.trim().toLowerCase())
      .filter(Boolean);

    if (names.length === 0) {
      message.error(t('users.atLeastOneUsername'));
      return;
    }

    setBatchModalVisible(false);
    batchForm.resetFields();
    void taskLog.runBatchCreateTask(names);
  };

  const handleDelete = async (username: string) => {
    try {
      const res: { code?: number } = await request({
        method: 'delete',
        url: `/users/${username}`,
      });
      if (res.code === 200) {
        message.success(t('users.deleteSuccess', { username }));
        void fetchUsers();
      }
    } catch {
      // Error handled by interceptor
    }
  };

  const handleFixNat = async (username: string) => {
    try {
      const res: { code?: number } = await request({
        method: 'post',
        url: `/users/${username}/fix-nat`,
      });
      if (res.code === 200) {
        message.success(t('users.natFixed', { username }));
      }
    } catch {
      // Error handled by interceptor
    }
  };

  const handleViewDetail = async (username: string) => {
    try {
      const res: { code?: number; data?: UserInfo } = await request({
        url: `/users/${username}/info`,
      });
      if (res.code === 200 && res.data) {
        setSelectedUser(res.data);
        setDetailModalVisible(true);
      }
    } catch {
      // Error handled by interceptor
    }
  };

  const isOdcInitialized = (user: User) =>
    Boolean(odcInitByUser[user.username] ?? getOdcStatus(user.username).initialized);

  const openOdcModal = async (record: User) => {
    if (taskLog.warnIfBusy()) {
      return;
    }
    const mode = isOdcInitialized(record) ? 'configure' : 'init';
    setOdcMode(mode);
    setOdcTargetUsername(record.username);
    odcForm.resetFields();
    setOdcModalVisible(true);
    setOdcModalLoading(true);
    try {
      const res: {
        code?: number;
        data?: { initialized?: boolean; config?: OdcEnvFormPayload };
      } = await request({ url: `/users/${record.username}/odc-env` });
      if (res.code === 200) {
        setOdcInitByUser((prev) => ({
          ...prev,
          [record.username]: Boolean(res.data?.initialized),
        }));
        if (res.data?.config) {
          const cfg = res.data.config;
          odcForm.setFieldsValue({
            default_agent: cfg.default_agent ?? 'claude',
            wecom_bot_id: cfg.wecom_bot_id ?? '',
            wecom_secret: cfg.wecom_secret ?? '',
            wecom_owner_id: cfg.wecom_owner_id ?? '',
            wecom_owner_name: cfg.wecom_owner_name ?? '',
            odc_port: cfg.odc_port,
            odc_display_name: cfg.odc_display_name ?? `${record.username}@odc-cloud`,
          });
        }
        if (res.data?.initialized) {
          setOdcMode('configure');
        }
      }
    } catch {
      setOdcModalVisible(false);
    } finally {
      setOdcModalLoading(false);
    }
  };

  const handleOdcSubmit = async (values: OdcEnvFormPayload) => {
    setOdcModalVisible(false);
    const result = await taskLog.runOdcEnvTask(odcTargetUsername, odcMode, values);
    if (result?.success && result.mode === 'init') {
      setOdcInitByUser((prev) => ({ ...prev, [odcTargetUsername]: true }));
    }
  };

  const handleToggleOdcServer = (username: string, action: 'start' | 'stop') => {
    void taskLog.runOdcServerTask(username, action);
  };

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
          {t('users.title')}
        </Title>
        <Space>
          <Input
            placeholder={t('users.searchUsers')}
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 250 }}
            allowClear
          />
          <Button
            icon={<UserAddOutlined />}
            onClick={() => {
              if (!taskLog.warnIfBusy()) {
                setBatchModalVisible(true);
              }
            }}
          >
            {t('users.batchCreate')}
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              if (!taskLog.warnIfBusy()) {
                setCreateModalVisible(true);
              }
            }}
          >
            {t('users.newUser')}
          </Button>
        </Space>
      </div>

      <UserTable
        users={filteredUsers}
        loading={loading}
        isOdcInitialized={isOdcInitialized}
        onViewDetail={handleViewDetail}
        onOpenTerminal={(username) => navigate(`/terminal/${username}`)}
        onFixNat={handleFixNat}
        onOpenOdcModal={openOdcModal}
        onDelete={handleDelete}
        onToggleOdcServer={handleToggleOdcServer}
      />

      <TaskLogPanel
        title={taskLog.getLogTitle()}
        status={taskLog.logStatus}
        text={taskLog.logText}
        username={taskLog.logUsername}
        exitCode={taskLog.logExitCode}
        autoScroll={taskLog.logAutoScroll}
        taskRunning={taskLog.taskRunning}
        emptyText={taskLog.getLogEmptyText()}
        userLabel={taskLog.getLogUserLabel()}
        preRef={taskLog.logPreRef}
        onScroll={taskLog.handleLogScroll}
        onJumpToLatest={taskLog.jumpLogToLatest}
        onClear={taskLog.resetLog}
      />

      <CreateUserModal
        open={createModalVisible}
        form={form}
        onCancel={() => {
          setCreateModalVisible(false);
          form.resetFields();
        }}
        onSubmit={handleCreate}
      />

      <BatchCreateModal
        open={batchModalVisible}
        form={batchForm}
        onCancel={() => {
          setBatchModalVisible(false);
          batchForm.resetFields();
        }}
        onSubmit={handleBatchCreate}
      />

      <UserDetailModal
        open={detailModalVisible}
        user={selectedUser}
        onClose={() => setDetailModalVisible(false)}
        onOpenTerminal={(username) => {
          setDetailModalVisible(false);
          navigate(`/terminal/${username}`);
        }}
      />

      <OdcEnvModal
        open={odcModalVisible}
        loading={odcModalLoading}
        mode={odcMode}
        form={odcForm}
        onCancel={() => {
          setOdcModalVisible(false);
          odcForm.resetFields();
        }}
        onSubmit={handleOdcSubmit}
      />
    </div>
  );
};

export default Users;
