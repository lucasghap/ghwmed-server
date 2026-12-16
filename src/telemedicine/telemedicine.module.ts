import { Module } from '@nestjs/common';
import { RolesGuard } from 'src/auth/roles.guard';
import { PrismaService } from 'src/prima.service';
import { GhealthwayClient } from './ghealthway.client';
import { GhealthwayConfigService } from './ghealthway-config.service';
import { GteleClient } from './gtele.client';
import { TelemedicineAccessGuard } from './telemedicine-access.guard';
import { TelemedicineAccessService } from './telemedicine-access.service';
import { TelemedicineController } from './telemedicine.controller';
import { TelemedicineService } from './telemedicine.service';

@Module({
  controllers: [TelemedicineController],
  providers: [
    TelemedicineService,
    GteleClient,
    GhealthwayClient,
    GhealthwayConfigService,
    PrismaService,
    RolesGuard,
    TelemedicineAccessService,
    TelemedicineAccessGuard,
  ],
  // O admin usa o client, a configuração e o cache de status para salvar e testar a integração
  exports: [
    GhealthwayClient,
    GhealthwayConfigService,
    TelemedicineAccessService,
  ],
})
export class TelemedicineModule {}
