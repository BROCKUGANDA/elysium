import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';
import { WorkerService } from './worker.service.js';

export async function startWorker(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, { logger: ['error', 'warn', 'log'] });
  app.enableShutdownHooks();
  const worker = app.get(WorkerService);
  const interval = Number(process.env.WORKER_INTERVAL_MS || '2000');
  worker.start(Number.isFinite(interval) && interval >= 500 ? interval : 2000);
  process.on('SIGINT', () => {
    worker.onApplicationShutdown();
    void app.close().finally(() => process.exit(0));
  });
  process.on('SIGTERM', () => {
    worker.onApplicationShutdown();
    void app.close().finally(() => process.exit(0));
  });
}
