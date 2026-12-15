import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TelemedicineAccessService } from './telemedicine-access.service';

export const ALLOW_WHEN_DISABLED_KEY = 'telemedicine:allow-when-disabled';

// Rota que precisa responder mesmo com o módulo desligado (ex.: dizer ao front que ele está desligado)
export const AllowWhenDisabled = () =>
  SetMetadata(ALLOW_WHEN_DISABLED_KEY, true);

@Injectable()
export class TelemedicineAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: TelemedicineAccessService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_WHEN_DISABLED_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (allowed) {
      return true;
    }

    const request = context.switchToHttp().getRequest();

    if (!(await this.access.isEnabled(request.user?.sub))) {
      throw new ForbiddenException(
        'Teleconsulta não habilitada para esta unidade',
      );
    }

    return true;
  }
}
