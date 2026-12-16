import { Injectable } from '@nestjs/common';
import { GhealthwayClient } from './ghealthway.client';
import { isTelemedicineTester } from './telemedicine-testers';

const ACCESS_CACHE_TTL_MS = 30_000;

export type AccessDeniedReason =
  | 'not_configured'
  | 'module_disabled'
  | 'ghealthway_unreachable';

export type TelemedicineAccess = {
  enabled: boolean;
  reason?: AccessDeniedReason;
};

// O módulo GTele é habilitado por unidade no admin do Ghealthway. Como o ghwmed-server usa uma única
// API key (uma unidade), o status vale para todo o servidor. Guardar em memória evita uma ida ao
// Ghealthway a cada requisição; desligar o módulo leva até um TTL para valer.
// Só entram no cache respostas do Ghealthway (habilitado ou módulo desligado): falta de configuração
// e falha de comunicação são refeitas na próxima chamada, e salvar a integração no admin limpa o cache.
@Injectable()
export class TelemedicineAccessService {
  private cached: { access: TelemedicineAccess; expiresAt: number } | null =
    null;

  constructor(private readonly ghealthway: GhealthwayClient) {}

  // Testador passa sempre, sem cache: a lista é por usuário e o status guardado vale para a unidade toda
  async getAccess(userId?: string): Promise<TelemedicineAccess> {
    if (isTelemedicineTester(userId)) {
      return { enabled: true };
    }

    const now = Date.now();

    if (this.cached && this.cached.expiresAt > now) {
      return this.cached.access;
    }

    const result = await this.ghealthway.checkStatus();

    if (!result.ok) {
      // Key recusada é configuração errada: o admin precisa corrigir a integração
      return {
        enabled: false,
        reason:
          result.reason === 'unreachable'
            ? 'ghealthway_unreachable'
            : 'not_configured',
      };
    }

    const access: TelemedicineAccess = result.enabled
      ? { enabled: true }
      : { enabled: false, reason: 'module_disabled' };

    this.cached = { access, expiresAt: now + ACCESS_CACHE_TTL_MS };

    return access;
  }

  async isEnabled(userId?: string) {
    return (await this.getAccess(userId)).enabled;
  }

  // Chamado ao salvar a integração: a configuração mudou, o status guardado não vale mais
  invalidate() {
    this.cached = null;
  }
}
