import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const recentTimestamps: number[] = [];
let totalRequests = 0;
let error5xxCount = 0;

export function getTrafficStats() {
  const cutoff = Date.now() - 60_000;
  while (recentTimestamps.length > 0 && recentTimestamps[0] < cutoff) {
    recentTimestamps.shift();
  }
  return {
    totalRequests,
    requestsLastMinute: recentTimestamps.length,
    error5xxCount,
  };
}

@Injectable()
export class TrafficMiddleware implements NestMiddleware {
  use(_req: Request, res: Response, next: NextFunction): void {
    totalRequests++;
    recentTimestamps.push(Date.now());
    res.on('finish', () => {
      if (res.statusCode >= 500) {
        error5xxCount++;
      }
    });
    next();
  }
}
