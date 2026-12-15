import { Injectable } from '@nestjs/common';
import { GhealthwayClient } from './ghealthway.client';
import { isTelemedicineTester } from './telemedicine-testers';

const ACCESS_CACHE_TTL_MS = 30_000;

// O módulo GTele é habilitado por unidade no admin do Ghealthway. Como o ghwmed-server usa uma única
// API key (uma unidade), o status vale para todo o servidor. Guardar em memória evita uma ida ao
// Ghealthway a cada requisição; desligar o módulo leva até um TTL para valer.
// Só respostas bem-sucedidas entram no cache: se o Ghealthway falhar, o erro sobe e o acesso é negado.
@Injectable()
export class TelemedicineAccessService {
  private cached: { enabled: boolean; expiresAt: number } | null = null;

  constructor(private readonly ghealthway: GhealthwayClient) {}

  // Testador passa sempre, sem cache: a lista é por usuário e o status guardado vale para a unidade toda
  async isEnabled(userId?: string) {
    if (isTelemedicineTester(userId)) {
      return true;
    }

    const now = Date.now();

    if (this.cached && this.cached.expiresAt > now) {
      return this.cached.enabled;
    }

    const { enabled } = await this.ghealthway.getGteleStatus();

    this.cached = {
      enabled: enabled === true,
      expiresAt: now + ACCESS_CACHE_TTL_MS,
    };

    return this.cached.enabled;
  }
}
