import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export function formatIstNow(): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'medium',
    hour12: true,
  }).format(new Date());
}

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    let dbStatus: 'connected' | 'not_configured' | 'error' = 'not_configured';
    if (process.env.DATABASE_URL) {
      try {
        await this.prisma.$queryRaw`SELECT 1`;
        dbStatus = 'connected';
      } catch {
        dbStatus = 'error';
      }
    }

    return {
      status: 'ok',
      service: 'pymet-sharing-backend',
      database: dbStatus,
      timestamp: new Date().toISOString(),
      serverTimeIst: formatIstNow(),
      timezone: 'Asia/Kolkata (IST)',
    };
  }
}
