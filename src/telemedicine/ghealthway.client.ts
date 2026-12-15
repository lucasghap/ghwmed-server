import {
  BadGatewayException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosRequestConfig } from 'axios';

export type GhealthwayPatient = {
  id: string;
  name: string;
  cpf_masked: string;
};

const GHEALTHWAY_REQUEST_TIMEOUT_MS = 10000;

// Busca de pacientes no ghealthway_v2. A unidade vem da API key, nunca do front.
@Injectable()
export class GhealthwayClient {
  // `actorId` é o médico logado: o Ghealthway confere se ele é testador quando o módulo está desligado
  searchPatients(search: string, actorId?: string) {
    return this.request<{
      health_unit_id: string;
      patients: GhealthwayPatient[];
    }>({
      method: 'GET',
      url: '/gtele/integration/patients',
      params: { search },
      actorId,
    });
  }

  // Diz se a unidade da API key tem o módulo GTele habilitado no Ghealthway
  getGteleStatus() {
    return this.request<{ enabled: boolean }>({
      method: 'GET',
      url: '/gtele/integration/status',
    });
  }

  getPatient(patientId: string, actorId?: string) {
    return this.request<GhealthwayPatient & { health_unit_id: string }>({
      method: 'GET',
      url: `/gtele/integration/patients/${encodeURIComponent(patientId)}`,
      actorId,
    });
  }

  private async request<T>(
    config: AxiosRequestConfig & { actorId?: string },
  ): Promise<T> {
    const { actorId, ...axiosConfig } = config;
    const baseURL = process.env.GHEALTHWAY_API_URL?.trim();
    const apiKey = process.env.GHEALTHWAY_API_KEY?.trim();

    if (!baseURL || !apiKey) {
      throw new ServiceUnavailableException(
        'Integração com o Ghealthway não configurada',
      );
    }

    try {
      const response = await axios.request<T>({
        ...axiosConfig,
        baseURL: baseURL.replace(/\/+$/, ''),
        headers: {
          'x-api-key': apiKey,
          ...(actorId ? { 'x-gtele-actor-id': actorId } : {}),
        },
        timeout: GHEALTHWAY_REQUEST_TIMEOUT_MS,
      });

      return response.data;
    } catch (error) {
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
