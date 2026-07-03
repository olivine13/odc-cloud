import React from 'react';
import {
  Button,
  Descriptions,
  Modal,
  Space,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { DesktopOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import type { UserInfo } from '../types';

const { Text, Paragraph } = Typography;

interface UserDetailModalProps {
  open: boolean;
  user: UserInfo | null;
  onClose: () => void;
  onOpenTerminal: (username: string) => void;
}

const UserDetailModal: React.FC<UserDetailModalProps> = ({
  open,
  user,
  onClose,
  onOpenTerminal,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      title={t('users.userDetails')}
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="close" onClick={onClose}>
          {t('common.close')}
        </Button>,
        <Button
          key="terminal"
          type="primary"
          icon={<DesktopOutlined />}
          onClick={() => {
            if (user) {
              onOpenTerminal(user.username);
            }
          }}
        >
          {t('users.openTerminal')}
        </Button>,
      ]}
      width={700}
    >
      {user && (
        <Tabs
          items={[
            {
              key: 'info',
              label: t('users.containerInfo'),
              children: (
                <Descriptions bordered column={1} size="small">
                  <Descriptions.Item label={t('common.username')}>
                    {user.username}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('users.machine')}>
                    {user.machine}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('users.containerIp')}>
                    {user.container_ip}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('users.sshPort')}>
                    {user.ssh_port}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('users.workspace')}>
                    {user.workspace}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('users.diskUsage')}>
                    {user.disk_usage}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('common.status')}>
                    <Tag color={user.container_status === 'running' ? 'success' : 'error'}>
                      {user.container_status}
                    </Tag>
                  </Descriptions.Item>
                </Descriptions>
              ),
            },
            {
              key: 'ssh',
              label: t('users.sshConnection'),
              children: (
                <Space direction="vertical" style={{ width: '100%' }}>
                  <div>
                    <Text strong>{t('users.sshCommand')}:</Text>
                    <Paragraph
                      copyable={{ text: user.ssh_command }}
                      code
                      style={{ background: '#f6f8fa', padding: 12 }}
                    >
                      {user.ssh_command}
                    </Paragraph>
                  </div>
                  <div>
                    <Text strong>{t('users.vscodeConfig')}:</Text>
                    <Paragraph
                      copyable={{ text: user.vscode_config }}
                      code
                      style={{ background: '#f6f8fa', padding: 12 }}
                    >
                      {user.vscode_config}
                    </Paragraph>
                  </div>
                </Space>
              ),
            },
          ]}
        />
      )}
    </Modal>
  );
};

export default UserDetailModal;
