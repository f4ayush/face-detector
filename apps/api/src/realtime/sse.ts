import type { Response } from 'express';
import pg from 'pg';
import type { BatchEvent } from '@photo-validator/shared';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { BATCH_EVENTS_CHANNEL } from './notify.js';

const HEARTBEAT_MS = 25_000;

/** Fan-out of Postgres notifications to connected SSE clients, grouped by batch. */
class BatchEventHub {
  private readonly subscribers = new Map<string, Set<Response>>();
  private client: pg.Client | null = null;
  private connecting: Promise<void> | null = null;
  private heartbeat: NodeJS.Timeout | null = null;

  async subscribe(batchId: string, res: Response): Promise<() => void> {
    await this.ensureListening();
    let set = this.subscribers.get(batchId);
    if (!set) {
      set = new Set();
      this.subscribers.set(batchId, set);
    }
    set.add(res);
    return () => {
      const current = this.subscribers.get(batchId);
      current?.delete(res);
      if (current && current.size === 0) this.subscribers.delete(batchId);
    };
  }

  /** Called by the API process itself (e.g. after a delete) so local clients update at once. */
  broadcast(event: BatchEvent): void {
    const set = this.subscribers.get(event.batchId);
    if (!set) return;
    const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const res of set) {
      if (!res.writableEnded) res.write(frame);
    }
  }

  async close(): Promise<void> {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const set of this.subscribers.values()) for (const res of set) res.end();
    this.subscribers.clear();
    await this.client?.end().catch(() => undefined);
    this.client = null;
    this.connecting = null;
  }

  private async ensureListening(): Promise<void> {
    if (this.client) return;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const client = new pg.Client({ connectionString: env.DATABASE_URL });
      await client.connect();
      client.on('notification', (msg) => {
        if (msg.channel !== BATCH_EVENTS_CHANNEL || !msg.payload) return;
        try {
          this.broadcast(JSON.parse(msg.payload) as BatchEvent);
        } catch (err) {
          logger.warn({ err }, 'bad batch event payload');
        }
      });
      client.on('error', (err) => {
        logger.error({ err }, 'LISTEN connection lost; reconnecting on next subscribe');
        this.client = null;
        this.connecting = null;
      });
      await client.query(`LISTEN ${BATCH_EVENTS_CHANNEL}`);
      this.client = client;
      this.heartbeat ??= setInterval(() => {
        for (const set of this.subscribers.values())
          for (const res of set) if (!res.writableEnded) res.write(': ping\n\n');
      }, HEARTBEAT_MS);
    })();
    return this.connecting;
  }
}

export const batchEventHub = new BatchEventHub();

/** Prepare an Express response as an SSE stream. */
export function openSseStream(res: Response): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write('retry: 3000\n\n');
}
