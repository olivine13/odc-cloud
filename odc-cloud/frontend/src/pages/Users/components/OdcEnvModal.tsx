import React from 'react';
import {
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Spin,
} from 'antd';
import { useTranslation } from 'react-i18next';
import type { FormInstance } from 'antd';
import type { OdcEnvFormPayload } from '@/api/odc-env-stream';
import { ODC_AGENTS } from '../types';

interface OdcEnvModalProps {
  open: boolean;
  loading: boolean;
  mode: 'init' | 'configure';
  form: FormInstance;
  onCancel: () => void;
  onSubmit: (values: OdcEnvFormPayload) => void;
}

const OdcEnvModal: React.FC<OdcEnvModalProps> = ({
  open,
  loading,
  mode,
  form,
  onCancel,
  onSubmit,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      title={
        mode === 'init'
          ? t('users.odcEnvModalInitTitle')
          : t('users.odcEnvModalConfigureTitle')
      }
      open={open}
      onCancel={onCancel}
      footer={null}
      width={560}
    >
      <Spin spinning={loading} tip={t('users.odcConfigLoading')}>
        <Form form={form} layout="vertical" onFinish={onSubmit}>
          <Form.Item
            name="default_agent"
            label={t('users.odcDefaultAgent')}
            rules={[{ required: true, message: t('users.odcDefaultAgentRequired') }]}
            initialValue="claude"
          >
            <Select>
              {ODC_AGENTS.map((agent) => (
                <Select.Option key={agent} value={agent}>
                  {agent}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="odc_port"
            label={t('users.odcPort')}
            rules={[{ required: true, message: t('users.odcPortRequired') }]}
          >
            <InputNumber min={1} max={65535} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="wecom_bot_id" label={t('users.odcWecomBotId')}>
            <Input />
          </Form.Item>
          <Form.Item name="wecom_secret" label={t('users.odcWecomSecret')}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="wecom_owner_id" label={t('users.odcWecomOwnerId')}>
            <Input />
          </Form.Item>
          <Form.Item name="wecom_owner_name" label={t('users.odcWecomOwnerName')}>
            <Input />
          </Form.Item>
          <Form.Item name="odc_display_name" label={t('users.odcDisplayName')}>
            <Input placeholder={t('users.odcDisplayNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button onClick={onCancel}>{t('common.cancel')}</Button>
              <Button type="primary" htmlType="submit" disabled={loading}>
                {mode === 'init' ? t('users.initOdcEnv') : t('users.configureOdcEnv')}
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Spin>
    </Modal>
  );
};

export default OdcEnvModal;
