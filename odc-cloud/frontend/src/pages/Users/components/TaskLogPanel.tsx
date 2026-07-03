import React from 'react';
import { Button, Card, Space, Tag, Typography } from 'antd';
import { ClearOutlined, FileTextOutlined, VerticalAlignBottomOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import type { TaskLogStatus } from '../types';

const { Text } = Typography;

interface TaskLogPanelProps {
  title: string;
  status: TaskLogStatus;
  text: string;
  username: string;
  exitCode?: number;
  autoScroll: boolean;
  taskRunning: boolean;
  emptyText: string;
  userLabel: string | null;
  preRef: React.RefObject<HTMLPreElement>;
  onScroll: () => void;
  onJumpToLatest: () => void;
  onClear: () => void;
}

const TaskLogPanel: React.FC<TaskLogPanelProps> = ({
  title,
  status,
  text,
  username,
  exitCode,
  autoScroll,
  taskRunning,
  emptyText,
  userLabel,
  preRef,
  onScroll,
  onJumpToLatest,
  onClear,
}) => {
  const { t } = useTranslation();

  const statusTag = () => {
    switch (status) {
      case 'running':
        return <Tag color="processing">{t('users.createLogRunning')}</Tag>;
      case 'success':
        return <Tag color="success">{t('users.createLogSuccess')}</Tag>;
      case 'failed':
        return <Tag color="error">{t('users.createLogFailed')}</Tag>;
      case 'partial':
        return <Tag color="warning">{t('users.createLogPartial')}</Tag>;
      default:
        return null;
    }
  };

  return (
    <Card
      title={
        <Space>
          <FileTextOutlined />
          {title}
        </Space>
      }
      style={{ marginTop: 24 }}
      extra={
        <Space>
          {!autoScroll && (text || status === 'running') && (
            <Button size="small" icon={<VerticalAlignBottomOutlined />} onClick={onJumpToLatest}>
              {t('users.createLogScrollToLatest')}
            </Button>
          )}
          <Button
            size="small"
            icon={<ClearOutlined />}
            onClick={onClear}
            disabled={taskRunning}
          >
            {t('users.createLogClear')}
          </Button>
        </Space>
      }
    >
      <Space style={{ marginBottom: 12 }} wrap>
        {statusTag()}
        {username && status === 'running' && userLabel && (
          <Text type="secondary">{userLabel}</Text>
        )}
        {exitCode !== undefined && status !== 'idle' && status !== 'running' && (
          <Text type="secondary">{t('users.createLogExitCode', { code: exitCode })}</Text>
        )}
      </Space>
      <pre
        ref={preRef}
        onScroll={onScroll}
        style={{
          margin: 0,
          padding: 12,
          minHeight: 160,
          maxHeight: 400,
          overflow: 'auto',
          background: '#1e1e1e',
          color: '#d4d4d4',
          borderRadius: 4,
          fontFamily: 'Menlo, Monaco, Consolas, monospace',
          fontSize: 12,
          lineHeight: 1.5,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {text || emptyText}
      </pre>
    </Card>
  );
};

export default TaskLogPanel;
