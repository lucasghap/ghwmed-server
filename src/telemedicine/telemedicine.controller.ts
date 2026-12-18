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
import { LookupSchedulesDto, lookupSchedulesSchema } from './dto/schedule.dto';
import {
  SearchPatientsDto,
  searchPatientsSchema,
} from './dto/search-patients.dto';
import {
  AllowWhenDisabled,
  TelemedicineAccessGuard,
} from './telemedicine-access.guard';
import { TelemedicineAccessService } from './telemedicine-access.service';
import { TelemedicineService } from './telemedicine.service';

@Controller('telemedicine')
@UseGuards(JwtGuard, RolesGuard, TelemedicineAccessGuard)
@Roles(...CLINICAL_ROLES)
export class TelemedicineController {
  constructor(
    private readonly telemedicineService: TelemedicineService,
    private readonly access: TelemedicineAccessService,
  ) {}

  // O front usa esta rota para mostrar ou esconder o card Teleconsulta
  @Get('access')
  @AllowWhenDisabled()
  async getAccess(@CurrentUser() user: AuthUser) {
    return this.access.getAccess(user.id);
  }

  @Get('patients')
  searchPatients(
    @Query(new ZodValidationPipe(searchPatientsSchema))
    query: SearchPatientsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.telemedicineService.searchPatients(user.id, query.search);
  }

  @Post('rooms')
  createRoom(
    @Body(new ZodValidationPipe(createRoomSchema)) body: CreateRoomDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.telemedicineService.createRoom(user.id, body.patient_id);
  }

  @Post('schedules/lookup')
  lookupSchedules(
    @Body(new ZodValidationPipe(lookupSchedulesSchema))
    body: LookupSchedulesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.telemedicineService.lookupSchedules(user.id, body.schedule_ids);
  }

  @Post('schedules/:scheduleId/join')
  joinSchedule(
    @Param('scheduleId') scheduleId: string,
    @Body(new ZodValidationPipe(createTicketSchema)) body: CreateTicketDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.telemedicineService.joinSchedule(
      user.id,
      scheduleId,
      body.return_url,
    );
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
