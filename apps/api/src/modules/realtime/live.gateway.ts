import { OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { Redis } from 'ioredis';
import { loadConfig } from '../../config.js';

interface LiveEnvelope {
  room?: unknown;
  event?: unknown;
  data?: unknown;
}

@WebSocketGateway({ namespace: '/live', cors: { origin: true, credentials: true } })
export class LiveGateway implements OnGatewayInit, OnGatewayConnection, OnModuleDestroy {
  @WebSocketServer()
  server!: Server;

  private subscriber: Redis | null = null;

  afterInit(): void {
    const config = loadConfig();
    if (!config.redisUrl) return;
    this.subscriber = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null });
    this.subscriber.on('message', (channel: string, message: string) => {
      this.handleRedisMessage(channel, message);
    });
    this.subscriber
      .connect()
      .then(() => this.subscriber?.subscribe('elysium:live', 'elysium:events'))
      .catch((error: unknown) => console.warn(`[realtime] Redis subscribe failed: ${error instanceof Error ? error.message : 'unknown'}`));
  }

  onModuleDestroy(): void {
    this.subscriber?.disconnect();
  }

  handleConnection(client: Socket): void {
    void client.join('public');
  }

  @SubscribeMessage('subscribe')
  handleSubscribe(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): { ok: boolean } {
    if (typeof body !== 'object' || body === null || !('room' in body) || typeof body.room !== 'string') return { ok: false };
    const room = body.room;
    if (!/^(public|competition:[0-9a-fA-F-]{36})$/.test(room)) return { ok: false };
    void client.join(room);
    return { ok: true };
  }

  private handleRedisMessage(channel: string, message: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    if (typeof parsed !== 'object' || parsed === null) return;
    const record = parsed as Record<string, unknown>;
    if (channel === 'elysium:live') {
      const room = typeof record.room === 'string' ? record.room : null;
      const event = typeof record.event === 'string' ? record.event : null;
      if (!room || !event) return;
      this.server.to(room).emit(event, record.data ?? {});
    } else {
      this.server.to('public').emit('platform.event', {
        type: typeof record.type === 'string' ? record.type : 'Event',
        aggregateType: typeof record.aggregateType === 'string' ? record.aggregateType : null,
        aggregateId: typeof record.aggregateId === 'string' ? record.aggregateId : null,
        payload: record.payload ?? {},
      });
      if (typeof record.aggregateType === 'string' && record.aggregateType === 'competition' && typeof record.aggregateId === 'string') {
        this.server.to(`competition:${record.aggregateId}`).emit('platform.event', record);
      }
    }
  }
}
