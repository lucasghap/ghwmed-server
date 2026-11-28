import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { AuthUser, CurrentUser } from 'src/auth/jwt/current-user';
import { JwtGuard } from 'src/auth/jwt/jwt-guard';
import { ConfirmCheckinDto, FindMyShiftsDto, ReadQrDto } from './dto/shifts.dto';
import { ShiftsService } from './shifts.service';

/**
 * Prefixo `shifts-duty` (e não `shifts`): `schedules` já existe com outro
 * sentido (agenda ambulatorial/cirúrgica) e "shifts" sozinho seria ambíguo
 * perto dele. Aqui é só o ponto do plantão — check-in e check-out.
 */
@Controller('shifts-duty')
@UseGuards(JwtGuard)
export class ShiftsController {
  constructor(private readonly shiftsService: ShiftsService) {}

  @Get()
  @UsePipes(ZodValidationPipe)
  findMyShifts(
    @Query() query: FindMyShiftsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.shiftsService.findMyShifts(user.id, query);
  }

  @Post('/read')
  @HttpCode(200)
  @UsePipes(ZodValidationPipe)
  readQr(@Body() body: ReadQrDto, @CurrentUser() user: AuthUser) {
    return this.shiftsService.readQr(user.id, body);
  }

  @Post('/confirm')
  @HttpCode(200)
  @UsePipes(ZodValidationPipe)
  confirmCheckin(
    @Body() body: ConfirmCheckinDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.shiftsService.confirmCheckin(user.id, body);
  }
}
