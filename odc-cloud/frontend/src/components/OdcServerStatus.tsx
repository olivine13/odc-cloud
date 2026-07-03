import React, { useState } from 'react';
import { Button, Space, Tag, Tooltip, message } from 'antd';
import { CaretRightOutlined, PoweroffOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import type { OdcServerAction } from '@/api/odc-server-stream';
import { streamOdcServerStart, streamOdcServerStop } from '@/api/odc-server-stream';
import { useOdcStatus } from '@/contexts/OdcStatusContext';

interface OdcServerStatusProps {
  username: string;
  onToggleServer?: (username: string, action: OdcServerAction) => void;
}

const OdcServerStatusCell: React.FC<OdcServerStatusProps> = ({
  username,
  onToggleServer,
}) => {
  const { t } = useTranslation();
  const [toggling, setToggling] = useState(false);
  const { status, port } = useOdcStatus(username);

  const handleToggle = async (action: OdcServerAction) => {
    if (onToggleServer) {
      onToggleServer(username, action);
      return;
    }

    setToggling(true);
    try {
      const streamFn = action === 'start' ? streamOdcServerStart : streamOdcServerStop;
      await streamFn(username, () => {});
      message.success(
        action === 'start'
          ? t('odcServer.startSuccess', { username })
          : t('odcServer.stopSuccess', { username })
      );
    } catch {
      // Error handled by stream API / caller
    } finally {
      setToggling(false);
    }
  };

  const isActive = status === 'active';
  const label = isActive ? 'Active' : 'STOP';
  const portHint = port ? `:${port}` : '';

  return (
    <Space size={4}>
      <Tooltip title={port ? t('odcServer.portHint', { port }) : undefined}>
        <Tag color={isActive ? 'success' : 'default'}>
          {label}
          {portHint}
        </Tag>
      </Tooltip>
      <Tooltip title={isActive ? t('odcServer.stop') : t('odcServer.start')}>
        <Button
          type="text"
          size="small"
          icon={isActive ? <PoweroffOutlined /> : <CaretRightOutlined />}
          loading={toggling && !onToggleServer}
          onClick={() => void handleToggle(isActive ? 'stop' : 'start')}
        />
      </Tooltip>
    </Space>
  );
};

export default OdcServerStatusCell;
