import { BadRequestException } from '@nestjs/common'
import { IntegrationStatus, IntegrationType } from '@prisma/client'
import { PrismaService } from 'src/prima.service'

/**
 * A integração do GHAP Flow: a API que fala com o ERP MV dentro do cliente.
 *
 * Fica guardada como qualquer outra integração, cadastrada na tela de Admin —
 * o token não aparece em código nem em variável de ambiente, e nunca sai deste
 * servidor.
 */
export async function findErpIntegration(prisma: PrismaService) {
  const integration = await prisma.integration.findFirst({
    where: { type: IntegrationType.ERP, status: IntegrationStatus.ACTIVE },
    orderBy: { created_at: 'desc' },
  })

  if (!integration) {
    throw new BadRequestException('Integração do GHAP Flow não configurada')
  }

  if (!integration.token?.trim()) {
    throw new BadRequestException('Token do GHAP Flow não configurado')
  }

  return {
    url: integration.url.replace(/\/+$/, ''),
    token: integration.token.trim(),
  }
}
