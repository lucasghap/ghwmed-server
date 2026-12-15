import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { AuthUser, CurrentUser } from 'src/auth/jwt/current-user';
import { JwtGuard } from 'src/auth/jwt/jwt-guard';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { CLINICAL_ROLES } from './clinical-roles';
import { CreateRoomDto, createRoomSchema } from './dto/create-room.dto';
import { CreateTicketDto, createTicketSchema } from './dto/create-ticket.dto';
import {
  SearchPatientsDto,
  searchPatientsSchema,
} from './dto/search-patients.dto';
import { TelemedicineService } from './telemedicine.service';

@Controller('telemedicine')
@UseGuards(JwtGuard, RolesGuard)
@Roles(...CLINICAL_ROLES)
export class TelemedicineController {
  constructor(private readonly telemedicineService: TelemedicineService) {}

  @Get('patients')
  searchPatients(
    @Query(new ZodValidationPipe(searchPatientsSchema))
    query: SearchPatientsDto,
  ) {
    return this.telemedicineService.searchPatients(query.search);
  }

  @Post('rooms')
  createRoom(
    @Body(new ZodValidationPipe(createRoomSchema)) body: CreateRoomDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.telemedicineService.createRoom(user.id, body.patient_id);
  }

  @Get('rooms')
  listRooms(@CurrentUser() user: AuthUser) {
    return this.telemedicineService.listRooms(user.id);
  }

  @Get('rooms/:id')
  getRoom(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.telemedicineService.getRoom(user.id, id);
  }

  @Post('rooms/:id/ticket')
  createTicket(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createTicketSchema)) body: CreateTicketDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.telemedicineService.createTicket(user.id, id, body.return_url);
  }

  @Post('rooms/:id/end')
  endRoom(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.telemedicineService.endRoom(user.id, id);
  }
}
