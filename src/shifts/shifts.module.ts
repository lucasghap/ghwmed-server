import { Module } from '@nestjs/common';
import { PrismaService } from 'src/prima.service';
import { GworkService } from './gwork.service';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';

@Module({
  controllers: [ShiftsController],
  providers: [ShiftsService, GworkService, PrismaService],
})
export class ShiftsModule {}
