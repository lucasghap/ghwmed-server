import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { AuthUser, CurrentUser } from 'src/auth/jwt/current-user';
import { JwtGuard } from 'src/auth/jwt/jwt-guard';
import {
  FindBedsDto,
  FindPatientAttendancesDto,
  SearchOptionsDto,
  SearchPatientsDto,
} from './dto/patient-search.dto';
import { PatientSearchService } from './patient-search.service';

/**
 * Pesquisa livre: o médico procura qualquer paciente do MV, internado ou não,
 * e chega aos atendimentos dele. As abas clínicas do atendimento continuam
 * sendo servidas pelos módulos existentes (`/diagnostics`, `/lab-exams`, …).
 */
@Controller('patient-search')
@UseGuards(JwtGuard)
export class PatientSearchController {
  constructor(private readonly patientSearchService: PatientSearchService) {}

  @Get('/filters')
  findFilterOptions() {
    return this.patientSearchService.findFilterOptions();
  }

  @Get('/providers')
  @UsePipes(ZodValidationPipe)
  findProviders(@Query() query: SearchOptionsDto) {
    return this.patientSearchService.findProviders(query);
  }

  @Get('/beds')
  @UsePipes(ZodValidationPipe)
  findBeds(@Query() query: FindBedsDto) {
    return this.patientSearchService.findBeds(query);
  }

  @Get('/patients')
  @UsePipes(ZodValidationPipe)
  searchPatients(
    @Query() query: SearchPatientsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.patientSearchService.searchPatients(user.id, query);
  }

  @Get('/patients/:id')
  findPatient(@Param('id', ParseIntPipe) id: number) {
    return this.patientSearchService.findPatient(id);
  }

  @Get('/patients/:id/attendances')
  @UsePipes(ZodValidationPipe)
  findPatientAttendances(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: FindPatientAttendancesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.patientSearchService.findPatientAttendances(user.id, id, query);
  }
}
