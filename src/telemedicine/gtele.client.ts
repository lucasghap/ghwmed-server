import {
  BadGatewayException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosRequestConfig } from 'axios';

export type GteleRoomStatus = 'waiting' | 'in_progress' | 'ended';

export type GteleRoom = {
  id: string;
  health_unit_id: string;
  patient_external_id: string;
  patient_name: string;
  doctor_external_id: string | null;
  doctor_name: string;
  status: GteleRoomStatus;
  schedule_id?: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
};

export type CreateGteleRoomPayload = {
  health_unit_id: string;
  patient_external_id: string;
  patient_name: string;
  doctor_external_id: string;
  doctor_name: string;
  doctor_cpf?: string;
};

export type GteleTheme = {
  kind: 'gdoctor';
  primary_color?: string;
  secondary_color?: string;
  logo_url?: string;
  unit_name?: string;
};

export type CreateGteleTicketPayload = {
  role: 'doctor';
  identity: string;
  name: string;
  theme: GteleTheme;
  return_url?: string;
};

const GTELE_REQUEST_TIMEOUT_MS = 10000;

// Cliente HTTP do gtele-server. A API key nunca é repassada ao front.
@Injectable()
export class GteleClient {
  createRoom(payload: CreateGteleRoomPayload) {
    return this.request<GteleRoom>({
      method: 'POST',
      url: '/integration/rooms',
      data: payload,
    });
  }

  listRooms(params: { doctor_external_id: string; status?: string }) {
    return this.request<GteleRoom[]>({
      method: 'GET',
      url: '/integration/rooms',
      params,
    });
  }

  getRoom(roomId: string) {
    return this.request<GteleRoom>({
      method: 'GET',
      url: `/integration/rooms/${encodeURIComponent(roomId)}`,
    });
  }

  createTicket(roomId: string, payload: CreateGteleTicketPayload) {
    return this.request<{ ticket: string; expires_at: string }>({
      method: 'POST',
      url: `/integration/rooms/${encodeURIComponent(roomId)}/tickets`,
      data: payload,
    });
  }

  endRoom(roomId: string) {
    return this.request<GteleRoom>({
      method: 'POST',
      url: `/integration/rooms/${encodeURIComponent(roomId)}/end`,
    });
  }

  private async request<T>(config: AxiosRequestConfig): Promise<T> {
    const baseURL = process.env.GTELE_API_URL?.trim();
    const apiKey = process.env.GTELE_API_KEY?.trim();

    if (!baseURL || !apiKey) {
      throw new ServiceUnavailableException('Integração GTELE não configurada');
    }

    try {
      const response = await axios.request<T>({
        ...config,
        baseURL: baseURL.replace(/\/+$/, ''),
        headers: { 'x-api-key': apiKey },
        timeout: GTELE_REQUEST_TIMEOUT_MS,
      });

      return response.data;
    } catch (error) {
      throw this.toHttpException(error);
    }
  }

  private toHttpException(error: any) {
    const status = error?.response?.status;
    const message = error?.response?.data?.message;

    if (status === 404) {
      return new NotFoundException(message ?? 'Sala não encontrada');
    }
    if (status === 410) return new GoneException(error.response.data);
    if (status === 403) {
      return new ForbiddenException(message ?? 'Acesso negado');
    }

    return new BadGatewayException(
      'Falha ao comunicar com o serviço de teleconsulta',
    );
  }
}
