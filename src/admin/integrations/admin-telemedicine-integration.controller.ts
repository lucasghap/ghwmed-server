import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthUser, CurrentUser } from 'src/auth/jwt/current-user';
import { JwtGuard } from 'src/auth/jwt/jwt-guard';
import { USER_ROLES } from 'src/auth/roles';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { AdminTelemedicineIntegrationService } from './admin-telemedicine-integration.service';
import {
  SaveTelemedicineIntegrationDto,
  TestTelemedicineIntegrationDto,
} from './dto/save-telemedicine-integration.dto';

// Rota própria (e não /admin/integrations/:id): a Teleconsulta é única por instalação
// e a API key é write-only
@Controller('admin/telemedicine-integration')
@UseGuards(JwtGuard, RolesGuard)
@Roles(USER_ROLES.ADMIN)
export class AdminTelemedicineIntegrationController {
  constructor(private readonly service: AdminTelemedicineIntegrationService) {}

  @Get()
  get() {
    return this.service.get();
  }

  @Put()
  save(
    @CurrentUser() actor: AuthUser,
    @Body() dto: SaveTelemedicineIntegrationDto,
  ) {
    return this.service.save(actor.id, dto);
  }

  @Post('test')
  @HttpCode(200)
  test(@Body() dto: TestTelemedicineIntegrationDto) {
    return this.service.test(dto);
  }
}
