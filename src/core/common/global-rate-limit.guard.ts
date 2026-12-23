import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { EnvironmentVariables, NodeEnv } from '../config/env.validation';
import type { AppRequest } from './request-context';

const WINDOW_MS = 60_000;
const MAX_ENTRIES = 20_000;
const SECOND_MS = 1000;

interface Entry {
  count: number;
  /** End of the counting window. */
  until: number;
}

/**
 * A request budget per IP address, applied to every route ahead of every other
 * guard: a cheap first line of defense against a flood of requests, in-memory
 * (one API instance; same approach as AttemptTracker). Endpoints that need a
 * tighter limit (sign-in, password change, ...) keep their own `@Throttle`
 * rule, checked afterwards. Skipped in tests, which replay many requests
 * through one instance faster than any real user could.
 */
@Injectable()
export class GlobalRateLimitGuard implements CanActivate {
  private readonly entries = new Map<string, Entry>();
  private readonly limit: number;
  private readonly enabled: boolean;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.limit = config.get('API_RATE_LIMIT', { infer: true });
    this.enabled = config.get('NODE_ENV', { infer: true }) !== NodeEnv.Test;
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.enabled) {
      return true;
    }
    const request = context.switchToHttp().getRequest<AppRequest>();
    const key = request.ip ?? 'unknown';
    const now = Date.now();

    let entry = this.entries.get(key);
    if (!entry || entry.until <= now) {
      this.purge(now);
      entry = { count: 0, until: now + WINDOW_MS };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > this.limit) {
      const response = context.switchToHttp().getResponse<Response>();
      response.setHeader('Retry-After', Math.ceil((entry.until - now) / SECOND_MS));
      throw new ThrottlerException();
    }
    return true;
  }

  private purge(now: number): void {
    if (this.entries.size < MAX_ENTRIES) {
      return;
    }
    for (const [key, entry] of this.entries) {
      if (entry.until <= now) {
        this.entries.delete(key);
      }
    }
    if (this.entries.size >= MAX_ENTRIES) {
      this.entries.clear();
    }
  }
}
