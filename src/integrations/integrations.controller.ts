import {
  BadRequestException,
  Controller,
  Get,
  Param,
  UseGuards,
} from '@nestjs/common'
import { IntegrationStatus, IntegrationType } from '@prisma/client'
import { JwtGuard } from 'src/auth/jwt/jwt-guard'
import { findActiveIntegration } from 'src/common/integrations/find-active-integration'
import { PrismaService } from 'src/prima.service'

/**
 * Suporte ao modo PROXY, em que o gdoctor serve um sistema externo por baixo
 * do próprio domínio — para integrações em endereço interno do cliente, que o
 * navegador do usuário não alcança.
 *
 * Qual integração e qual endereço vêm do cadastro (Admin > Integrações), lidos
 * em tempo de execução: nada de endereço de cliente em código ou .env.
 */
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Primeiro segmento do caminho de cada integração em modo proxy.
   *
   * O front precisa disso antes de saber quem é o usuário, para decidir se uma
   * requisição qualquer pertence ao sistema externo. Sistemas como o MatrixNET
   * derivam a própria raiz do primeiro segmento da URL
   * (`location.pathname.split('/')[1]`), então o caminho precisa ser o mesmo do
   * sistema original — e é por ele que o front reconhece o que encaminhar.
   *
   * Sem autenticação de propósito: devolve só um pedaço de caminho, nunca o
   * endereço, o host ou as credenciais. Quem proxia de fato exige sessão.
   */
  @Get('/proxy-prefixes')
  async findProxyPrefixes() {
    const integrations = await this.prisma.integration.findMany({
      where: { status: IntegrationStatus.ACTIVE, response: 'PROXY' },
      select: { type: true, url: true },
    })

    const prefixes = integrations
      .map((integration) => {
        try {
          const [, prefix] = new URL(integration.url).pathname.split('/')

          return prefix ? { type: integration.type, prefix } : null
        } catch {
          return null
        }
      })
      .filter((item): item is { type: IntegrationType; prefix: string } =>
        Boolean(item),
      )

    return { data: prefixes }
  }

  @UseGuards(JwtGuard)
  @Get('/active/:type')
  findActive(@Param('type') type: string) {
    const integrationType = IntegrationType[type as keyof typeof IntegrationType]

    if (!integrationType) {
      throw new BadRequestException('Tipo de integração inválido')
    }

    return findActiveIntegration(this.prisma, integrationType)
  }
}
