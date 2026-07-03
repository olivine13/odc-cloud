import axios, { AxiosError } from 'axios';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { message } from 'antd';
import { getApiUrl } from '../config/api';
import i18n from '@/i18n';

export interface ApiError extends Error {
  apiResponse?: {
    code?: number;
    data?: unknown;
    message?: string;
  };
}

function createApiError(messageText: string, apiResponse?: ApiError['apiResponse']): ApiError {
  const err = new Error(messageText) as ApiError;
  err.apiResponse = apiResponse;
  return err;
}

const request = axios.create({
  baseURL: '',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

request.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (config.url) {
      config.url = getApiUrl(config.url);
    }

    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

request.interceptors.response.use(
  (response: AxiosResponse) => {
    if (response.data && response.data.code !== undefined && response.data.code !== 200) {
      message.error(response.data.message || i18n.t('errors.requestFailed'));
      return Promise.reject(
        createApiError(
          response.data.message || i18n.t('errors.requestFailed'),
          response.data
        )
      );
    }
    return response.data;
  },
  (error: AxiosError) => {
    if (error.response) {
      const status = error.response.status;
      const data = error.response.data as { message?: string; code?: number; data?: unknown };

      if (status === 401) {
        message.error(i18n.t('errors.sessionExpired'));
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = import.meta.env.BASE_URL;
      } else if (status === 403) {
        message.error(i18n.t('errors.permissionDenied'));
      } else if (status === 404) {
        message.error(data?.message || i18n.t('errors.resourceNotFound'));
      } else if (status === 500) {
        message.error(data?.message || i18n.t('errors.serverError'));
      } else {
        message.error(data?.message || i18n.t('errors.requestFailedStatus', { status }));
      }
      return Promise.reject(
        createApiError(data?.message || i18n.t('errors.requestFailed'), data)
      );
    } else if (error.request) {
      message.error(i18n.t('errors.networkError'));
    } else {
      message.error(i18n.t('errors.requestError', { message: error.message }));
    }
    return Promise.reject(error);
  }
);

export default request;
