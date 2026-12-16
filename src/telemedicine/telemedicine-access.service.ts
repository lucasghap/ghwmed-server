import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/prima.service';
import { GhealthwayConfigService } from './ghealthway-config.service';
import { GhealthwayClient } from './ghealthway.client';
import { normalizeCpf, readModeConfig } from './telemedicine-mode';

const ACCESS_CACHE_TTL_MS = 30_000;

export type AccessDeniedReason =
  | 'not_configured'
  | 'module_disabled'
  | 'not_in_test_list'
  | 'ghealthway_unreachable';

export type TelemedicineAccess = {
  enabled: boolean;
  reason?: AccessDeniedReason;
};

// A teleconsulta só abre quando os DOIS lados permitem:
//   1. GDoctor (esta integração no admin): Desligado / Em teste (só os CPFs de médicos de teste) / Liberado;
//   2. Ghealthway: a unidade da API key não pode estar Desligada.
// O status do Ghealthway vale para o servidor todo (uma API key, uma unidade) e fica em memória por um TTL;
// só entram no cache respostas do Ghealthway (habilitado ou desligado): falta de configuração e falha de
// comunicação são refeitas na próxima chamada, e salvar a integração no admin limpa o cache.
@Injectable()
export class TelemedicineAccessService {
  private cached: { access: TelemedicineAccess; expiresAt: number } | null =
    null;

  constructor(
    private readonly ghealthway: GhealthwayClient,
    private readonly config: GhealthwayConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async getAccess(userId?: string): Promise<TelemedicineAccess> {
    const local = await this.checkLocal(userId);

    if (!local.enabled) {
      return local;
    }

    return this.checkGhealthway();
  }

  async isEnabled(userId?: string) {
    return (await this.getAccess(userId)).enabled;
  }

  // Chamado ao salvar a integração: a configuração mudou, o status guardado não vale mais
  invalidate() {
    this.cached = null;
  }

  // Lado GDoctor. Sem integração cadastrada o servidor pode estar usando o .env (grday): segue liberado
  // por esse lado e o Ghealthway decide.
  private async checkLocal(userId?: string): Promise<TelemedicineAccess> {
    const stored = await this.config.getStored();

    if (!stored) {
      return { enabled: true };
    }

    const { mode, testCpfs } = readModeConfig(stored.config);

    if (mode === 'live') {
      return { enabled: true };
    }

    if (mode === 'off') {
      return { enabled: false, reason: 'module_disabled' };
    }

    const cpf = userId
      ? normalizeCpf(
          (
            await this.prisma.user.findUnique({
              where: { id: userId },
              select: { cpf: true },
            })
          )?.cpf,
        )
      : '';

    return cpf.length === 11 && testCpfs.includes(cpf)
      ? { enabled: true }
      : { enabled: false, reason: 'not_in_test_list' };
  }

  private async checkGhealthway(): Promise<TelemedicineAccess> {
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
}
