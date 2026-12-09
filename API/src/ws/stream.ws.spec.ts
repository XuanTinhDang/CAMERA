import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import WebSocket from 'ws';
import { attachStreamWs } from './stream.ws.js';

describe('camera stream websocket', () => {
  let server: Server;
  let webSocketServer: ReturnType<typeof attachStreamWs>;

  afterEach(async () => {
    if (webSocketServer) {
      await new Promise<void>((resolve) => webSocketServer.close(() => resolve()));
    }
    if (server?.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects clients without an authenticated session', async () => {
    server = createServer();
    webSocketServer = attachStreamWs(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP server address');

    const client = new WebSocket(`ws://127.0.0.1:${address.port}/ws/stream?id=1`);
    const close = new Promise<number>((resolve, reject) => {
      client.once('close', (code) => resolve(code));
      client.once('error', reject);
    });

    await expect(close).resolves.toBe(4401);
  });
});
