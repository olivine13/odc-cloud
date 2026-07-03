import React from 'react';
import { Button, Form, Input, Modal, Space } from 'antd';
import { useTranslation } from 'react-i18next';
import type { FormInstance } from 'antd';

interface CreateUserModalProps {
  open: boolean;
  form: FormInstance;
  onCancel: () => void;
  onSubmit: (values: { username: string }) => void;
}

const CreateUserModal: React.FC<CreateUserModalProps> = ({
  open,
  form,
  onCancel,
  onSubmit,
}) => {
  const { t } = useTranslation();

  return (
    <Modal title={t('users.createUser')} open={open} onCancel={onCancel} footer={null}>
      <Form form={form} onFinish={onSubmit} layout="vertical">
        <Form.Item
          name="username"
          label={t('common.username')}
          rules={[
            { required: true, message: t('login.usernameRequired') },
            {
              pattern: /^[a-z0-9_]{3,20}$/,
              message: t('users.usernamePattern'),
            },
          ]}
        >
          <Input placeholder={t('users.usernamePlaceholder')} />
        </Form.Item>
        <Form.Item>
          <Space>
            <Button onClick={onCancel}>{t('common.cancel')}</Button>
            <Button type="primary" htmlType="submit">
              {t('common.create')}
            </Button>
          </Space>
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default CreateUserModal;
