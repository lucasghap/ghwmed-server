import { Module } from '@nestjs/common';
import { PrismaService } from 'src/prima.service';
import { IntegrationsController } from './integrations.controller';

@Module({
  controllers: [IntegrationsController],
  providers: [PrismaService],
})
export class IntegrationsModule {}
