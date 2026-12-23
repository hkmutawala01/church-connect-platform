import { Controller, Get, Header, HttpStatus, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { collectDefaultMetrics, Registry } from 'prom-client';
import { Public } from '../common/auth.guard';
import { DatabaseService } from '../common/database.service';

const metricsRegistry = new Registry();
collectDefaultMetrics({ register: metricsRegistry, prefix: 'church_connect_' });

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  @Public()
  @Get('health/live')
  live() {
    return { status: 'ok', service: 'church-connect-api', timestamp: new Date().toISOString() };
  }

  @Public()
  @Get('health/ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    const dbReady = await this.database.checkReady();
    if (!dbReady) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return {
      status: dbReady ? 'ready' : 'not_ready',
      checks: {
        database: dbReady ? 'up' : 'down',
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async metrics(): Promise<string> {
    return metricsRegistry.metrics();
  }
}
