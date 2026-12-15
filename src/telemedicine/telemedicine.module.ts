import { Module } from '@nestjs/common';
import { PrismaService } from 'src/prima.service';
import { GhealthwayClient } from './ghealthway.client';
import { GteleClient } from './gtele.client';
import { TelemedicineController } from './telemedicine.controller';
import { TelemedicineService } from './telemedicine.service';

@Module({
  controllers: [TelemedicineController],
  providers: [
    TelemedicineService,
    GteleClient,
    GhealthwayClient,
    PrismaService,
  ],
})
export class TelemedicineModule {}
