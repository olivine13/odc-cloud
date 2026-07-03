import { useCallback, useEffect, useState } from 'react';
import request from '@/api/request';
import type { User } from '../types';

export function useUsersList() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res: { code?: number; data?: { items?: User[] } } = await request({
        url: '/users',
      });
      if (res.code === 200) {
        setUsers(res.data?.items || []);
      }
    } catch {
      // Error handled by interceptor
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  return { users, loading, fetchUsers };
}
