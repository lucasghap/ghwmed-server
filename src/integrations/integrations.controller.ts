import {
  BadRequestException,
  Controller,
  Get,
  Param,
  UseGuards,
} from '@nestjs/common'
import { IntegrationType } from '@prisma/client'
import { JwtGuard } from 'src/auth/jwt/jwt-guard'
import { findActiveIntegration } from 'src/common/integrations/find-active-integration'
import { PrismaService } from 'src/prima.service'

/**
 * Qual integração está valendo para um tipo, para o usuário logado.
 *
 * Existe por causa do modo PROXY: quando o sistema externo mora em endereço
 * interno do cliente, o gdoctor serve esse sistema por baixo do próprio
 * domínio, e o proxy precisa descobrir o destino a cada requisição — inclusive
 * nos assets que o sistema externo pede depois (JS, CSS, XHR). Nada disso fica
 * em variável de ambiente ou no código: o endereço vem do cadastro da
 * integração, trocável pela tela de Admin.
 */
@UseGuards(JwtGuard)
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('/active/:type')
  findActive(@Param('type') type: string) {
    const integrationType = IntegrationType[type as keyof typeof IntegrationType]

    if (!integrationType) {
      throw new BadRequestException('Tipo de integração inválido')
    }

    return findActiveIntegration(this.prisma, integrationType)
  }
}
