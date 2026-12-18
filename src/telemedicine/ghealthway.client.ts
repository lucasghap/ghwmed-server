import {
  BadGatewayException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosRequestConfig } from 'axios';
import { GhealthwayConfigService } from './ghealthway-config.service';

export type GhealthwayPatient = {
  id: string;
  name: string;
  cpf_masked: string;
};

export type GhealthwayScheduleLookup = {
  schedule_id: string;
  teleconsult: boolean;
  patient_registered: boolean;
  room: { id: string; status: string; patient_present: boolean } | null;
};

export type GhealthwayScheduleRoom = {
  id: string;
  health_unit_id: string;
  status: string;
  doctor_external_id: string | null;
};

const GHEALTHWAY_REQUEST_TIMEOUT_MS = 10000;

export type GhealthwayStatusFailure =
  | 'not_configured'
  | 'invalid_key'
  | 'unreachable';

// Sem `strict` no projeto o TypeScript não estreita união por `ok`; campos opcionais deixam isso explícito
export type GhealthwayStatusResult = {
  ok: boolean;
  enabled?: boolean;
  reason?: GhealthwayStatusFailure;
};

// Busca de pacientes no ghealthway_v2. A unidade vem da API key, nunca do front.
@Injectable()
export class GhealthwayClient {
  constructor(private readonly config: GhealthwayConfigService) {}

  searchPatients(search: string) {
    return this.request<{
      health_unit_id: string;
      patients: GhealthwayPatient[];
    }>({
      method: 'GET',
      url: '/gtele/integration/patients',
      params: { search },
    });
  }

  // Diz se a unidade da API key tem o módulo GTele habilitado no Ghealthway. Nunca lança:
  // o resultado diz por que não deu, para a tela mostrar o motivo certo.
  // `override` permite testar URL e key ainda não salvas (rota de teste do admin).
  async checkStatus(override?: {
    baseURL: string;
    apiKey: string;
  }): Promise<GhealthwayStatusResult> {
    const config = override ?? (await this.config.resolve());

    if (!config) {
      return { ok: false, reason: 'not_configured' };
    }

    try {
      const response = await axios.request<{ enabled?: boolean }>({
        method: 'GET',
        url: '/gtele/integration/status',
        baseURL: config.baseURL,
        headers: { 'x-api-key': config.apiKey },
        timeout: GHEALTHWAY_REQUEST_TIMEOUT_MS,
        // A API não redireciona; seguir redirecionamento levaria a key para outro endereço
        maxRedirects: 0,
      });

      return { ok: true, enabled: response.data?.enabled === true };
    } catch (error) {
      const status = (error as any)?.response?.status;

      return {
        ok: false,
        reason:
          status === 401 || status === 403 ? 'invalid_key' : 'unreachable',
      };
    }
  }

  getPatient(patientId: string) {
    return this.request<GhealthwayPatient & { health_unit_id: string }>({
      method: 'GET',
      url: `/gtele/integration/patients/${encodeURIComponent(patientId)}`,
    });
  }

  // Badge de "pacientes agendados": quais ids (Oracle) são teleconsulta, com a sala se já existir
  lookupSchedules(scheduleIds: string[]) {
    return this.request<GhealthwayScheduleLookup[]>(
      {
        method: 'POST',
        url: '/gtele/integration/schedules/lookup',
        data: { schedule_ids: scheduleIds },
      },
      { passthrough: true },
    );
  }

  // Cria ou assume a sala do agendamento. O Ghealthway valida item, janela de 10 minutos e paciente.
  joinSchedule(
    scheduleId: string,
    body: {
      doctor: { external_id: string; name: string; cpf?: string };
      hr_agenda: string;
    },
  ) {
    return this.request<GhealthwayScheduleRoom>(
      {
        method: 'POST',
        url: `/gtele/integration/schedules/${encodeURIComponent(
          scheduleId,
        )}/join`,
        data: body,
      },
      { passthrough: true },
    );
  }

  private async request<T>(
    axiosConfig: AxiosRequestConfig,
    options: { passthrough?: boolean } = {},
  ): Promise<T> {
    const resolved = await this.config.resolve();

    if (!resolved) {
      throw new ServiceUnavailableException(
        'Integração com o Ghealthway não configurada',
      );
    }

    try {
      const response = await axios.request<T>({
        ...axiosConfig,
        baseURL: resolved.baseURL,
        maxRedirects: 0,
        headers: {
          'x-api-key': resolved.apiKey,
        },
        timeout: GHEALTHWAY_REQUEST_TIMEOUT_MS,
      });

      return response.data;
    } catch (error) {
      // Erros de regra do agendamento (janela, item, paciente) chegam ao médico com o motivo
      const status = (error as any)?.response?.status;

      if (options.passthrough && [403, 404, 409, 410, 422].includes(status)) {
        throw new HttpException((error as any).response.data, status);
      }

      throw this.toHttpException(error);
    }
  }

  private toHttpException(error: any) {
    if (error?.response?.status === 404) {
      return new NotFoundException('Paciente não encontrado');
    }

    return new BadGatewayException('Falha ao buscar pacientes no Ghealthway');
  }
}
