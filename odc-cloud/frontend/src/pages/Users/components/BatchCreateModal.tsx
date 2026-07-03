import React from 'react';
import { Button, Form, Input, Modal, Space } from 'antd';
import { useTranslation } from 'react-i18next';
import type { FormInstance } from 'antd';

const { TextArea } = Input;

interface BatchCreateModalProps {
  open: boolean;
  form: FormInstance;
  onCancel: () => void;
  onSubmit: (values: { usernames: string }) => void;
}

const BatchCreateModal: React.FC<BatchCreateModalProps> = ({
  open,
  form,
  onCancel,
  onSubmit,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      title={t('users.batchCreateUsers')}
      open={open}
      onCancel={onCancel}
      footer={null}
      width={500}
    >
      <Form form={form} onFinish={onSubmit} layout="vertical">
        <Form.Item
          name="usernames"
          label={t('users.usernames')}
          rules={[{ required: true, message: t('users.usernamesRequired') }]}
          extra={t('users.usernamesExtra')}
        >
          <TextArea rows={6} placeholder={t('users.usernamesPlaceholder')} />
        </Form.Item>
        <Form.Item>
          <Space>
            <Button onClick={onCancel}>{t('common.cancel')}</Button>
            <Button type="primary" htmlType="submit">
              {t('users.createAll')}
            </Button>
          </Space>
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default BatchCreateModal;
