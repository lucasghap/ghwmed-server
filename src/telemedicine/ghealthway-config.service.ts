import { Injectable } from '@nestjs/common';
import {
  Integration,
  IntegrationStatus,
  IntegrationType,
} from '@prisma/client';
import { PrismaService } from 'src/prima.service';

export const DEFAULT_GHEALTHWAY_API_URL = 'https://api.ghealthway.com';

export type GhealthwayConfig = {
  baseURL: string;
  apiKey: string;
  source: 'database' | 'env';
};

export function normalizeApiUrl(url: string) {
  return url.trim().replace(/\/+$/, '');
}

// De onde o GhealthwayClient tira URL e API key: primeiro a integração cadastrada no admin
// (tipo TELEMEDICINE, uma por instalação); sem cadastro, cai no .env (compatibilidade com o grday).
@Injectable()
export class GhealthwayConfigService {
  constructor(private readonly prisma: PrismaService) {}

  getStored(): Promise<Integration | null> {
    return this.prisma.integration.findFirst({
      where: { type: IntegrationType.TELEMEDICINE },
      orderBy: { created_at: 'desc' },
    });
  }

  getFromEnv(): GhealthwayConfig | null {
    const baseURL = process.env.GHEALTHWAY_API_URL?.trim();
    const apiKey = process.env.GHEALTHWAY_API_KEY?.trim();

    if (!baseURL || !apiKey) {
      return null;
    }

    return { baseURL: normalizeApiUrl(baseURL), apiKey, source: 'env' };
  }

  // null = teleconsulta sem configuração utilizável. Integração cadastrada e inativa
  // desliga a teleconsulta de propósito: não volta para o .env.
  async resolve(): Promise<GhealthwayConfig | null> {
    const stored = await this.getStored();

    if (!stored) {
      return this.getFromEnv();
    }

    const apiKey = stored.token?.trim();

    if (stored.status !== IntegrationStatus.ACTIVE || !apiKey) {
      return null;
    }

    return {
      baseURL: normalizeApiUrl(stored.url || DEFAULT_GHEALTHWAY_API_URL),
      apiKey,
      source: 'database',
    };
  }
}
