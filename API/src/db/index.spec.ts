import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sql from 'mssql';

let getPool: typeof import('./index.js').getPool;

beforeEach(async () => {
  vi.stubEnv('DB_SERVER', 'localhost');
  vi.stubEnv('DB_NAME', 'camera-test');
  vi.stubEnv('DB_USER', 'test-user');
  vi.stubEnv('DB_PASSWORD', 'test-password');
  vi.resetModules();
  ({ getPool } = await import('./index.js'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('database connection pool', () => {
  it('reuses the in-flight pool connection', async () => {
    const connection = { connected: true };
    const connect = vi.spyOn(sql.ConnectionPool.prototype, 'connect').mockResolvedValue(connection as never);

    const first = getPool();
    const second = getPool();

    expect(first).toBe(second);
    await expect(first).resolves.toBe(connection);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('allows a new connection attempt after a failed connection', async () => {
    const connection = { connected: true };
    const connect = vi
      .spyOn(sql.ConnectionPool.prototype, 'connect')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(connection as never);

    await expect(getPool()).rejects.toThrow('offline');
    await expect(getPool()).resolves.toBe(connection);
    expect(connect).toHaveBeenCalledTimes(2);
  });
});
