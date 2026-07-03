import React, { useState, useEffect } from 'react';
import {
  Card,
  Form,
  Input,
  InputNumber,
  Button,
  message,
  Typography,
  Space,
  Skeleton,
  Segmented,
} from 'antd';
import { SaveOutlined, ReloadOutlined, SettingOutlined, GlobalOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { changeAppLocale, type AppLocale, SUPPORTED_LOCALES } from '@/i18n';
import request from '@/api/request';

const { Title } = Typography;

interface SystemConfig {
  ssh_port_base: string;
  base_uid: string;
  default_password: string;
  admin_username: string;
  [key: string]: string;
}

const Settings: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [initialValues, setInitialValues] = useState<SystemConfig | null>(null);

  const fetchConfig = async () => {
    setLoading(true);
    try {
      const res: any = await request({ url: '/system/config' });
      if (res.code === 200) {
        const config = res.data || {};
        setInitialValues(config);
        form.setFieldsValue({
          ssh_port_base: config.ssh_port_base ? parseInt(config.ssh_port_base) : 20000,
          base_uid: config.base_uid ? parseInt(config.base_uid) : 2001,
          default_password: config.default_password || '123456',
        });
      }
    } catch (error) {
      // Error handled by interceptor
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  const handleSave = async (values: any) => {
    setSaving(true);
    try {
      const payload = {
        ssh_port_base: String(values.ssh_port_base),
        base_uid: String(values.base_uid),
        default_password: values.default_password,
      };

      const res: any = await request({
        method: 'put',
        url: '/system/config',
        data: payload,
      });
      if (res.code === 200) {
        message.success(t('settings.saveSuccess'));
        fetchConfig();
      }
    } catch (error) {
      // Error handled by interceptor
    } finally {
      setSaving(false);
    }
  };

  const handleLanguageChange = (value: string | number) => {
    const locale = String(value) as AppLocale;
    if (SUPPORTED_LOCALES.includes(locale)) {
      changeAppLocale(locale);
      message.success(t('common.languageSwitched'));
    }
  };

  if (loading) {
    return (
      <div>
        <Title level={4}>
          <SettingOutlined /> {t('settings.title')}
        </Title>
        <Skeleton active paragraph={{ rows: 8 }} />
      </div>
    );
  }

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
          <SettingOutlined /> {t('settings.title')}
        </Title>
        <Button icon={<ReloadOutlined />} onClick={fetchConfig} loading={loading}>
          {t('common.refresh')}
        </Button>
      </div>

      <Card
        title={
          <Space>
            <GlobalOutlined />
            {t('settings.languageSettings')}
          </Space>
        }
        style={{ maxWidth: 600, marginBottom: 24 }}
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
          {t('settings.languageDesc')}
        </Typography.Paragraph>
        <Segmented
          value={i18n.language}
          onChange={handleLanguageChange}
          options={[
            { label: t('common.languageZh'), value: 'zh-CN' },
            { label: t('common.languageEn'), value: 'en-US' },
          ]}
        />
      </Card>

      <Card title={t('settings.generalConfig')} style={{ maxWidth: 600 }}>
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSave}
          initialValues={{
            ssh_port_base: 20000,
            base_uid: 2001,
            default_password: '123456',
          }}
        >
          <Form.Item
            name="ssh_port_base"
            label={t('settings.sshPortBase')}
            rules={[
              { required: true, message: t('settings.sshPortBaseRequired') },
              {
                type: 'number',
                min: 1024,
                max: 65000,
                message: t('settings.sshPortBaseRange'),
              },
            ]}
            extra={t('settings.sshPortBaseExtra')}
          >
            <InputNumber style={{ width: '100%' }} />
          </Form.Item>

          <Form.Item
            name="base_uid"
            label={t('settings.baseUid')}
            rules={[
              { required: true, message: t('settings.baseUidRequired') },
              {
                type: 'number',
                min: 1000,
                max: 60000,
                message: t('settings.baseUidRange'),
              },
            ]}
            extra={t('settings.baseUidExtra')}
          >
            <InputNumber style={{ width: '100%' }} />
          </Form.Item>

          <Form.Item
            name="default_password"
            label={t('settings.defaultPassword')}
            rules={[
              { required: true, message: t('settings.defaultPasswordRequired') },
              { min: 4, message: t('settings.defaultPasswordMin') },
            ]}
            extra={t('settings.defaultPasswordExtra')}
          >
            <Input.Password />
          </Form.Item>

          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={saving} icon={<SaveOutlined />}>
                {t('settings.saveConfig')}
              </Button>
              <Button onClick={() => form.resetFields()}>{t('common.reset')}</Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>

      {initialValues && (
        <Card title={t('settings.currentSettings')} style={{ marginTop: 24, maxWidth: 600 }}>
          <p>
            <strong>{t('settings.adminUsername')}:</strong> {initialValues.admin_username || 'admin'}
          </p>
          <p>
            <strong>{t('settings.sshPortBase')}:</strong> {initialValues.ssh_port_base || '20000'}
          </p>
          <p>
            <strong>{t('settings.baseUid')}:</strong> {initialValues.base_uid || '2001'}
          </p>
          <p>
            <strong>{t('settings.defaultPassword')}:</strong>{' '}
            {initialValues.default_password ? '******' : t('settings.notSetPassword')}
          </p>
        </Card>
      )}
    </div>
  );
};

export default Settings;
