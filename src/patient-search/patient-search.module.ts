import { Module } from '@nestjs/common';
import { PrismaService } from 'src/prima.service';
import { PatientSearchController } from './patient-search.controller';
import { PatientSearchService } from './patient-search.service';

@Module({
  controllers: [PatientSearchController],
  providers: [PatientSearchService, PrismaService],
})
export class PatientSearchModule {}
