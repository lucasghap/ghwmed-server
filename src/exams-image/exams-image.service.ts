import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { IntegrationStatus, IntegrationType } from '@prisma/client';
import {
  applyReportUrlValues,
  extractOpenUrl,
  toBase64,
  withFelicioRochoSystem,
} from 'src/common/integrations/report-url';
import { OracleService } from 'src/oracle/oracle.service';
import { PrismaService } from 'src/prima.service';

@Injectable()
export class ExamsImageService {
  constructor(
    private oracle: OracleService,
    private prisma: PrismaService,
  ) {}

  async findByAttendanceId(attendanceId: number) {
    const examsImage = await this.oracle.query(`
      SELECT 
        pr.cd_ped_rx "requestId"
      ,ip.cd_itped_rx "itemRequestId"
      ,To_Char(pr.dt_pedido, 'dd/mm/yyyy') || ' ' || To_Char(pr.hr_pedido, 'hh24:mi') "date"
      ,er.ds_exa_rx "examName"
      ,ip.sn_realizado "done"
      ,ip.cd_laudo "reportId"
        FROM dbamv.ped_rx pr, dbamv.itped_rx ip, dbamv.exa_rx er
      WHERE pr.cd_ped_rx = ip.cd_ped_rx
        AND ip.cd_exa_rx = er.cd_exa_rx
        AND pr.cd_atendimento = :attendanceId
    `, {
      attendanceId
    })

    return examsImage
  }

  private findActiveIntegration() {
    return this.prisma.integration.findFirst({
      where: { type: IntegrationType.IMAGE_EXAM, status: IntegrationStatus.ACTIVE },
      orderBy: { created_at: 'desc' },
    })
  }

  /** Only what the tab needs to pick its columns; URLs and tokens stay on the server. */
  async findIntegrationSettings() {
    const integration = await this.findActiveIntegration()

    return {
      configured: Boolean(integration),
      separateReport: Boolean(integration?.separate_report && integration.report_url),
    }
  }

  async findReportSource(itemRequestId: number) {
    const [item] = await this.oracle.query(`
      SELECT
        pr.cd_ped_rx "requestId"
      ,ip.cd_itped_rx "itemRequestId"
      ,pr.cd_atendimento "attendanceId"
      ,ip.cd_laudo "reportId"
        FROM dbamv.ped_rx pr, dbamv.itped_rx ip
      WHERE pr.cd_ped_rx = ip.cd_ped_rx
        AND ip.cd_itped_rx = :itemRequestId
    `, {
      itemRequestId
    })

    if (!item) {
      throw new NotFoundException('Exame não encontrado')
    }

    const integration = await this.findActiveIntegration()

    if (!integration) {
      throw new NotFoundException('Integração não configurada')
    }

    return {
      ...item,
      integration: {
        url: integration.url,
        response: integration.response,
        separate_report: integration.separate_report,
        report_url: integration.report_url,
        report_response: integration.report_response,
        ghapflow_integration: integration.ghapflow_integration,
        // Só se existe: o token em si não sai daqui.
        has_token: Boolean(integration.token?.trim()),
      },
    }
  }

  /**
   * Laudo buscado por este servidor, levando o token da integração.
   *
   * A rota de laudo do GHAP Flow responde `401 Unauthorized` sem o header
   * `access_token` — é a mesma chamada que o Ghealthway faz. O download fica
   * aqui, e não na camada web, para o token não sair deste servidor.
   *
   * A resposta nem sempre é PDF: laudo de anatomia patológica que mora em
   * visualizador web volta como `{ mode: 'open_url', url }`, e aí o navegador
   * é mandado para lá.
   */
  async downloadReport(itemRequestId: number) {
    const { integration, ...item } = await this.findReportSource(itemRequestId)

    if (!integration.separate_report || !integration.report_url) {
      throw new BadRequestException('Laudo separado não configurado')
    }

    const url = withFelicioRochoSystem(
      applyReportUrlValues(integration.report_url, {
        cd_ped_rx: item.requestId,
        cd_itped_rx: item.itemRequestId,
        cd_atendimento: item.attendanceId,
        cd_laudo: item.reportId,
      }),
    )

    const token = await this.reportToken()

    const response = await fetch(url, {
      headers: token ? { access_token: token } : undefined,
    })

    if (!response.ok) {
      throw new BadRequestException(
        `O sistema do hospital recusou o laudo (HTTP ${response.status})` +
          (response.status === 401 || response.status === 403
            ? ' — confira o token da integração de exame de imagem.'
            : ''),
      )
    }

    const buffer = Buffer.from(await response.arrayBuffer())
    const openUrl = extractOpenUrl(buffer)

    if (openUrl) {
      return { mode: 'open_url' as const, url: openUrl }
    }

    return { mode: 'base64' as const, base64: toBase64(buffer) }
  }

  /**
   * Token da própria integração de exame de imagem; sem ele, o da integração
   * do GHAP Flow, para não precisar cadastrar o mesmo token duas vezes.
   */
  private async reportToken() {
    const integration = await this.findActiveIntegration()
    const own = integration?.token?.trim()

    if (own) return own

    const erp = await this.prisma.integration.findFirst({
      where: {
        type: IntegrationType.ERP,
        status: IntegrationStatus.ACTIVE,
      },
      orderBy: { created_at: 'desc' },
    })

    return erp?.token?.trim() || undefined
  }
}
