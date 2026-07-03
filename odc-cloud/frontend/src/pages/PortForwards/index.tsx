import React, { useState, useEffect } from 'react';
import {
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  message,
  Typography,
  Popconfirm,
  InputNumber,
} from 'antd';
import { PlusOutlined, DeleteOutlined, ApiOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import request from '@/api/request';
import { useAuthStore } from '@/stores/auth';

const { Title } = Typography;

interface PortForward {
  id: number;
  username: string;
  host_port: number;
  container_port: number;
  protocol: string;
  lan_ip: string;
  description: string;
  status: string;
  rule: string;
}

const PortForwards: React.FC = () => {
  const { t } = useTranslation();
  const { user, isAdmin } = useAuthStore();
  const [rules, setRules] = useState<PortForward[]>([]);
  const [users, setUsers] = useState<Array<{ username: string; ssh_port: number }>>([]);
  const [loading, setLoading] = useState(false);
  const [usersLoading, setUsersLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [form] = Form.useForm();
  const [submitLoading, setSubmitLoading] = useState(false);

  const fetchRules = async () => {
    setLoading(true);
    try {
      const res: any = await request({ url: '/port-forwards' });
      if (res.code === 200) {
        setRules(res.data?.items || []);
      }
    } catch (error) {
      // Error handled by interceptor
    } finally {
      setLoading(false);
    }
  };

  const fetchUsers = async () => {
    if (!isAdmin) {
      return;
    }
    setUsersLoading(true);
    try {
      const res: any = await request({ url: '/users' });
      if (res.code === 200) {
        setUsers(
          (res.data?.items || []).map((item: { username: string; ssh_port: number }) => ({
            username: item.username,
            ssh_port: item.ssh_port,
          }))
        );
      }
    } catch (error) {
      // Error handled by interceptor
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    fetchRules();
    fetchUsers();
  }, [isAdmin]);

  const openAddModal = () => {
    if (isAdmin) {
      void fetchUsers();
    }
    setModalVisible(true);
  };

  const handleAdd = async (values: any) => {
    setSubmitLoading(true);
    try {
      const res: any = await request({
        method: 'post',
        url: '/port-forwards',
        data: values,
      });
      if (res.code === 200) {
        message.success(t('portForwards.addSuccess'));
        setModalVisible(false);
        form.resetFields();
        fetchRules();
      }
    } catch (error) {
      // Error handled by interceptor
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleDelete = async (record: PortForward) => {
    try {
      const res: any = await request({
        method: 'delete',
        url: `/port-forwards/${record.username}/${record.host_port}`,
        params: { protocol: record.protocol },
      });
      if (res.code === 200) {
        message.success(t('portForwards.deleteSuccess'));
        fetchRules();
      }
    } catch (error) {
      // Error handled by interceptor
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'success';
      case 'inactive':
        return 'default';
      case 'error':
        return 'error';
      default:
        return 'processing';
    }
  };

  const columns = [
    {
      title: 'ID',
      dataIndex: 'id',
      key: 'id',
      width: 60,
    },
    ...(isAdmin
      ? [
          {
            title: t('common.username'),
            dataIndex: 'username',
            key: 'username',
          },
        ]
      : []),
    {
      title: t('portForwards.hostPort'),
      dataIndex: 'host_port',
      key: 'host_port',
    },
    {
      title: t('portForwards.containerPort'),
      dataIndex: 'container_port',
      key: 'container_port',
    },
    {
      title: t('portForwards.protocol'),
      dataIndex: 'protocol',
      key: 'protocol',
      render: (protocol: string) => <Tag color="blue">{protocol?.toUpperCase()}</Tag>,
    },
    {
      title: t('portForwards.lanIp'),
      dataIndex: 'lan_ip',
      key: 'lan_ip',
    },
    {
      title: t('portForwards.description'),
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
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
      title: t('common.actions'),
      key: 'actions',
      render: (_: any, record: PortForward) => (
        <Space>
          <Popconfirm
            title={t('portForwards.deleteForward')}
            description={t('portForwards.deleteConfirm', {
              hostPort: record.host_port,
              containerPort: record.container_port,
            })}
            onConfirm={() => handleDelete(record)}
            okText={t('common.yes')}
            cancelText={t('common.no')}
          >
            <Button danger icon={<DeleteOutlined />} size="small">
              {t('common.delete')}
            </Button>
          </Popconfirm>
        </Space>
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
          <ApiOutlined /> {t('portForwards.title')}
        </Title>
        <Button type="primary" icon={<PlusOutlined />} onClick={openAddModal}>
          {t('portForwards.addForward')}
        </Button>
      </div>

      <Table
        columns={columns}
        dataSource={rules}
        rowKey={(record) => `${record.username}-${record.host_port}-${record.protocol}`}
        loading={loading}
        pagination={{ pageSize: 10, showSizeChanger: true }}
        size="middle"
        scroll={{ x: true }}
      />

      <Modal
        title={t('portForwards.addPortForward')}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false);
          form.resetFields();
        }}
        footer={null}
      >
        <Form form={form} onFinish={handleAdd} layout="vertical">
          {isAdmin && (
            <Form.Item
              name="username"
              label={t('common.username')}
              rules={[{ required: true, message: t('portForwards.selectUsername') }]}
            >
              <Select
                placeholder={t('common.selectUser')}
                allowClear
                showSearch
                optionFilterProp="children"
                loading={usersLoading}
              >
                {users.map((item) => (
                  <Select.Option key={item.username} value={item.username}>
                    {item.username}
                    {item.ssh_port ? ` (:${item.ssh_port})` : ''}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
          )}
          {!isAdmin && (
            <Form.Item name="username" hidden initialValue={user?.username}>
              <Input />
            </Form.Item>
          )}
          <Form.Item
            name="host_port"
            label={t('portForwards.hostPort')}
            rules={[
              { required: true, message: t('portForwards.hostPortRequired') },
              {
                type: 'number',
                min: 1,
                max: 65535,
                message: t('portForwards.portRange'),
              },
            ]}
          >
            <InputNumber style={{ width: '100%' }} placeholder={t('portForwards.hostPortPlaceholder')} />
          </Form.Item>
          <Form.Item
            name="container_port"
            label={t('portForwards.containerPort')}
            rules={[
              { required: true, message: t('portForwards.containerPortRequired') },
              {
                type: 'number',
                min: 1,
                max: 65535,
                message: t('portForwards.portRange'),
              },
            ]}
          >
            <InputNumber
              style={{ width: '100%' }}
              placeholder={t('portForwards.containerPortPlaceholder')}
            />
          </Form.Item>
          <Form.Item
            name="protocol"
            label={t('portForwards.protocol')}
            initialValue="tcp"
            rules={[{ required: true }]}
          >
            <Select>
              <Select.Option value="tcp">TCP</Select.Option>
              <Select.Option value="udp">UDP</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item
            name="lan_ip"
            label={t('portForwards.lanIp')}
            extra={t('portForwards.lanIpOptional')}
          >
            <Input placeholder={t('portForwards.lanIpPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item name="description" label={t('portForwards.description')}>
            <Input.TextArea rows={2} placeholder={t('portForwards.descriptionPlaceholder')} />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button onClick={() => setModalVisible(false)}>{t('common.cancel')}</Button>
              <Button type="primary" htmlType="submit" loading={submitLoading}>
                {t('common.add')}
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default PortForwards;
