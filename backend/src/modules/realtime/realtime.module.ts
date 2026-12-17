import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { RealtimeGateway } from './realtime.gateway';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [RealtimeGateway, NotificationsService],
  exports: [RealtimeGateway, NotificationsService],
})
export class RealtimeModule {}
