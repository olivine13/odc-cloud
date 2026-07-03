import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import type { ApiError } from '@/api/request';
import { streamCreateUser } from '@/api/user-create-stream';
import { streamOdcEnvTask, type OdcEnvFormPayload } from '@/api/odc-env-stream';
import { streamOdcServerStart, streamOdcServerStop } from '@/api/odc-server-stream';
import type { OdcServerAction } from '@/api/odc-server-stream';
import type { TaskLogStatus, TaskType } from '../types';
import { extractScriptLog, formatRawScriptLog } from '../utils';

export function useTaskLog(onTaskComplete?: () => void) {
  const { t } = useTranslation();
  const [taskRunning, setTaskRunning] = useState(false);
  const [taskType, setTaskType] = useState<TaskType>('createUser');
  const [logStatus, setLogStatus] = useState<TaskLogStatus>('idle');
  const [logText, setLogText] = useState('');
  const [logUsername, setLogUsername] = useState('');
  const [logExitCode, setLogExitCode] = useState<number | undefined>(undefined);
  const [logAutoScroll, setLogAutoScroll] = useState(true);
  const logPreRef = useRef<HTMLPreElement>(null);
  const logScrollingRef = useRef(false);

  const scrollLogToBottom = useCallback(() => {
    const el = logPreRef.current;
    if (!el) {
      return;
    }
    logScrollingRef.current = true;
    el.scrollTop = el.scrollHeight;
    requestAnimationFrame(() => {
      logScrollingRef.current = false;
    });
  }, []);

  const handleLogScroll = () => {
    if (logScrollingRef.current) {
      return;
    }
    const el = logPreRef.current;
    if (!el) {
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 8) {
      setLogAutoScroll(false);
    }
  };

  const jumpLogToLatest = () => {
    setLogAutoScroll(true);
    scrollLogToBottom();
  };

  useEffect(() => {
    if (logAutoScroll) {
      scrollLogToBottom();
    }
  }, [logText, logAutoScroll, scrollLogToBottom]);

  const resetLog = () => {
    if (taskRunning) {
      return;
    }
    setLogStatus('idle');
    setLogText('');
    setLogUsername('');
    setLogExitCode(undefined);
  };

  const warnIfBusy = (): boolean => {
    if (taskRunning) {
      message.warning(t('users.createTaskBusy'));
      return true;
    }
    return false;
  };

  const appendLog = (chunk: string) => {
    setLogText((prev) => prev + chunk);
  };

  const beginTask = (type: TaskType, username: string) => {
    setTaskType(type);
    setTaskRunning(true);
    setLogStatus('running');
    setLogText('');
    setLogUsername(username);
    setLogExitCode(undefined);
    setLogAutoScroll(true);
  };

  const finishTaskSuccess = (exitCode?: number) => {
    setLogExitCode(exitCode);
    setLogStatus('success');
    onTaskComplete?.();
  };

  const finishTaskFailed = (error: ApiError, scriptLog?: ReturnType<typeof extractScriptLog>) => {
    if (scriptLog) {
      setLogText(formatRawScriptLog(scriptLog));
    }
    setLogExitCode(scriptLog?.exit_code);
    setLogStatus('failed');
    message.error(error.message);
  };

  const runSingleCreateTask = async (username: string) => {
    if (warnIfBusy()) {
      return;
    }
    beginTask('createUser', username);
    try {
      const data = await streamCreateUser(username, (_stream, chunk) => {
        appendLog(chunk);
      });
      finishTaskSuccess(data.script_log?.exit_code);
      message.success(t('users.createSuccess'));
    } catch (error) {
      finishTaskFailed(error as ApiError, extractScriptLog((error as ApiError).apiResponse?.data));
    } finally {
      setTaskRunning(false);
      setLogUsername('');
    }
  };

  const runBatchCreateTask = async (names: string[]) => {
    if (warnIfBusy()) {
      return;
    }
    setTaskType('createUser');
    setTaskRunning(true);
    setLogStatus('running');
    setLogText('');
    setLogUsername('');
    setLogExitCode(undefined);
    setLogAutoScroll(true);

    let allLogs = '';
    let successCount = 0;

    for (const username of names) {
      setLogUsername(username);
      allLogs += `=== ${username} ===\n`;
      setLogText(allLogs);

      try {
        const data = await streamCreateUser(username, (_stream, chunk) => {
          allLogs += chunk;
          setLogText(allLogs);
        });
        if (!allLogs.endsWith('\n')) {
          allLogs += '\n';
        }
        allLogs += '\n';
        setLogText(allLogs);
        setLogExitCode(data.script_log?.exit_code);
        successCount += 1;
      } catch (error) {
        const apiError = error as ApiError;
        const scriptLog = extractScriptLog(apiError.apiResponse?.data);
        if (scriptLog) {
          allLogs += formatRawScriptLog(scriptLog);
        } else {
          allLogs += `${apiError.message}\n`;
        }
        if (!allLogs.endsWith('\n')) {
          allLogs += '\n';
        }
        allLogs += '\n';
        setLogText(allLogs);
        setLogExitCode(scriptLog?.exit_code);
      }
    }

    if (successCount === names.length) {
      setLogStatus('success');
    } else if (successCount > 0) {
      setLogStatus('partial');
    } else {
      setLogStatus('failed');
    }

    message.success(t('users.batchComplete', { count: successCount }));
    onTaskComplete?.();
    setTaskRunning(false);
    setLogUsername('');
  };

  const runOdcEnvTask = async (
    username: string,
    mode: 'init' | 'configure',
    values: OdcEnvFormPayload
  ) => {
    if (warnIfBusy()) {
      return;
    }
    beginTask(mode === 'init' ? 'odcInit' : 'odcConfigure', username);
    try {
      const data = await streamOdcEnvTask(username, mode, values, (_stream, chunk) => {
        appendLog(chunk);
      });
      finishTaskSuccess(data.script_log?.exit_code);
      message.success(
        mode === 'init' ? t('users.odcInitSuccess') : t('users.odcConfigureSuccess')
      );
      if (mode === 'init') {
        message.info(t('users.odcPortForwardHint'));
      }
      return { success: true as const, mode };
    } catch (error) {
      finishTaskFailed(error as ApiError, extractScriptLog((error as ApiError).apiResponse?.data));
      return { success: false as const, mode };
    } finally {
      setTaskRunning(false);
      setLogUsername('');
    }
  };

  const runOdcServerTask = async (username: string, action: OdcServerAction) => {
    if (warnIfBusy()) {
      return false;
    }
    beginTask(action === 'start' ? 'odcStart' : 'odcStop', username);
    try {
      const streamFn = action === 'start' ? streamOdcServerStart : streamOdcServerStop;
      const data = await streamFn(username, (_stream, chunk) => {
        appendLog(chunk);
      });
      finishTaskSuccess(data.script_log?.exit_code);
      message.success(
        action === 'start'
          ? t('odcServer.startSuccess', { username })
          : t('odcServer.stopSuccess', { username })
      );
      return true;
    } catch (error) {
      finishTaskFailed(error as ApiError, extractScriptLog((error as ApiError).apiResponse?.data));
      return false;
    } finally {
      setTaskRunning(false);
      setLogUsername('');
    }
  };

  const getLogTitle = () => {
    switch (taskType) {
      case 'odcInit':
        return t('users.taskLogTitleOdcInit');
      case 'odcConfigure':
        return t('users.taskLogTitleOdcConfigure');
      case 'odcStart':
        return t('users.taskLogTitleOdcStart');
      case 'odcStop':
        return t('users.taskLogTitleOdcStop');
      default:
        return t('users.taskLogTitleCreate');
    }
  };

  const getLogEmptyText = () => {
    if (logStatus === 'running') {
      return t('users.createLogRunningPlaceholder');
    }
    return t('users.taskLogEmpty');
  };

  const getLogUserLabel = () => {
    if (logStatus !== 'running' || !logUsername) {
      return null;
    }
    return t('users.taskLogUser', { username: logUsername });
  };

  return {
    taskRunning,
    taskType,
    logStatus,
    logText,
    logUsername,
    logExitCode,
    logAutoScroll,
    logPreRef,
    resetLog,
    warnIfBusy,
    runSingleCreateTask,
    runBatchCreateTask,
    runOdcEnvTask,
    runOdcServerTask,
    getLogTitle,
    getLogEmptyText,
    getLogUserLabel,
    handleLogScroll,
    jumpLogToLatest,
  };
}
