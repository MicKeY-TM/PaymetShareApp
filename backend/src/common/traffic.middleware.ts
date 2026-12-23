import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const recentTimestamps: number[] = [];
let totalRequests = 0;
let error4xxCount = 0;
let error5xxCount = 0;
let totalLatencyMs = 0;

export function getTrafficStats() {
  const cutoff = Date.now() - 60_000;
  while (recentTimestamps.length > 0 && recentTimestamps[0] < cutoff) {
    recentTimestamps.shift();
  }
  return {
    totalRequests,
    requestsLastMinute: recentTimestamps.length,
    error4xxCount,
    error5xxCount,
    avgLatencyMs: totalRequests > 0 ? Math.round(totalLatencyMs / totalRequests) : 0,
  };
}

@Injectable()
export class TrafficMiddleware implements NestMiddleware {
  use(_req: Request, res: Response, next: NextFunction): void {
    const startedAt = Date.now();
    totalRequests++;
    recentTimestamps.push(startedAt);
    res.on('finish', () => {
      totalLatencyMs += Date.now() - startedAt;
      if (res.statusCode >= 500) {
        error5xxCount++;
      } else if (res.statusCode >= 400) {
        error4xxCount++;
      }
    });
    next();
  }
}
