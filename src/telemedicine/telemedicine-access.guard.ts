import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  ServiceUnavailableException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AccessDeniedReason,
  TelemedicineAccessService,
} from './telemedicine-access.service';

const DENIED_MESSAGES: Record<AccessDeniedReason, string> = {
  not_configured: 'Teleconsulta não configurada',
  module_disabled: 'Teleconsulta não habilitada para esta unidade',
  not_in_test_list: 'Você não está na lista de teste da Teleconsulta',
  ghealthway_unreachable: 'Não foi possível verificar a Teleconsulta agora',
};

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

    const access = await this.access.getAccess(request.user?.sub);

    if (!access.enabled) {
      const body = {
        message: DENIED_MESSAGES[access.reason],
        reason: access.reason,
      };

      // Falha para falar com o Ghealthway não é falta de permissão: 503, para tentar de novo
      throw access.reason === 'ghealthway_unreachable'
        ? new ServiceUnavailableException(body)
        : new ForbiddenException(body);
    }

    return true;
  }
}
