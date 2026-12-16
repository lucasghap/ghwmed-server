import { BadRequestException, Injectable } from '@nestjs/common';
import {
  Integration,
  IntegrationStatus,
  IntegrationType,
} from '@prisma/client';
import { PrismaService } from 'src/prima.service';
import {
  DEFAULT_GHEALTHWAY_API_URL,
  GhealthwayConfigService,
  normalizeApiUrl,
} from 'src/telemedicine/ghealthway-config.service';
import { GhealthwayClient } from 'src/telemedicine/ghealthway.client';
import { TelemedicineAccessService } from 'src/telemedicine/telemedicine-access.service';
import {
  MAX_TEST_CPFS,
  TELEMEDICINE_MODES,
  TelemedicineMode,
  parseCpfInput,
  readModeConfig,
} from 'src/telemedicine/telemedicine-mode';
import { AUDIT_ACTIONS, AdminAuditService } from '../admin-audit.service';
import {
  SaveTelemedicineIntegrationDto,
  TestTelemedicineIntegrationDto,
} from './dto/save-telemedicine-integration.dto';

const INTEGRATION_NAME = 'Teleconsulta (Ghealthway)';
const API_KEY_PREVIEW_LENGTH = 8;
const API_KEY_MIN_LENGTH = 16;
const API_KEY_MAX_LENGTH = 256;

const TEST_MESSAGES = {
  ok: 'Conexão com o Ghealthway funcionando.',
  not_configured: 'Informe a URL e a API key para testar.',
  invalid_key:
    'A API key foi recusada pelo Ghealthway. Confira se é a key da unidade.',
  unreachable: 'Não foi possível alcançar o Ghealthway nesta URL.',
  module_disabled:
    'Conexão ok, mas o módulo GTele não está habilitado para esta unidade no Ghealthway.',
} as const;

// Só os primeiros caracteres, como o admin do Ghealthway mostra. Key curta mostra menos,
// para o prefixo nunca revelar a maior parte dela.
export function maskApiKey(apiKey: string) {
  const visible = Math.min(
    API_KEY_PREVIEW_LENGTH,
    Math.floor(apiKey.length / 2),
  );

  return `${apiKey.slice(0, visible)}••••••••`;
}

function parseApiUrl(value: string) {
  const raw = value.trim();
  let parsed: URL;

  try {
    parsed = new URL(raw);
  } catch {
    throw new BadRequestException(
      'Informe uma URL válida para a API do Ghealthway',
    );
  }

  const allowedProtocols =
    process.env.NODE_ENV === 'production' ? ['https:'] : ['https:', 'http:'];

  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new BadRequestException(
      process.env.NODE_ENV === 'production'
        ? 'A URL da API do Ghealthway deve usar https'
        : 'A URL da API do Ghealthway deve usar http ou https',
    );
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new BadRequestException(
      'A URL da API não pode ter usuário, senha, query ou fragmento',
    );
  }

  return normalizeApiUrl(parsed.toString());
}

function parseApiKey(value: string | undefined) {
  const apiKey = value?.trim();

  if (!apiKey) {
    return undefined;
  }

  if (
    apiKey.length < API_KEY_MIN_LENGTH ||
    apiKey.length > API_KEY_MAX_LENGTH ||
    /\s/.test(apiKey)
  ) {
    throw new BadRequestException('A API key informada não parece válida');
  }

  return apiKey;
}

@Injectable()
export class AdminTelemedicineIntegrationService {
  constructor(
    private prisma: PrismaService,
    private audit: AdminAuditService,
    private config: GhealthwayConfigService,
    private client: GhealthwayClient,
    private access: TelemedicineAccessService,
  ) {}

  async get() {
    const stored = await this.config.getStored();

    if (stored) {
      return this.toPublic(stored);
    }

    // Sem cadastro, o servidor pode estar usando o .env (grday): a tela avisa, sem expor a key
    const fromEnv = this.config.getFromEnv();

    return {
      configured: false,
      source: fromEnv ? ('env' as const) : ('none' as const),
      url: fromEnv?.baseURL ?? DEFAULT_GHEALTHWAY_API_URL,
      default_url: DEFAULT_GHEALTHWAY_API_URL,
      status: IntegrationStatus.ACTIVE,
      mode: 'off' as TelemedicineMode,
      test_cpfs: [] as string[],
      has_key: false,
      key_preview: null,
    };
  }

  async save(actorId: string, dto: SaveTelemedicineIntegrationDto) {
    const stored = await this.config.getStored();
    const url = parseApiUrl(
      dto.url ?? stored?.url ?? DEFAULT_GHEALTHWAY_API_URL,
    );
    const apiKey = parseApiKey(dto.api_key);
    const status = this.parseStatus(dto.status, stored?.status);
    const modeConfig = this.parseModeConfig(dto, stored?.config);

    if (!apiKey && !stored?.token?.trim()) {
      throw new BadRequestException('Informe a API key da unidade');
    }

    // Trocar a URL sem trocar a key mandaria a key atual para outro endereço
    if (stored && !apiKey && normalizeApiUrl(stored.url) !== url) {
      throw new BadRequestException(
        'Ao trocar a URL, informe também a API key',
      );
    }

    const data = {
      name: INTEGRATION_NAME,
      provider: 'ghealthway',
      url,
      status,
      config: modeConfig,
      ...(apiKey ? { token: apiKey } : {}),
      updated_at: new Date(),
    };

    const saved = stored
      ? await this.prisma.integration.update({ where: { id: stored.id }, data })
      : await this.prisma.integration.create({
          data: { ...data, type: IntegrationType.TELEMEDICINE, token: apiKey },
        });

    // A configuração mudou: o status do módulo guardado em memória não vale mais
    this.access.invalidate();

    await this.audit.record({
      actorId,
      action: stored
        ? AUDIT_ACTIONS.INTEGRATION_UPDATED
        : AUDIT_ACTIONS.INTEGRATION_CREATED,
      entity: 'integration',
      entityId: saved.id,
      metadata: {
        type: saved.type,
        status: saved.status,
        mode: modeConfig.mode,
        test_cpfs_count: modeConfig.test_cpfs.length,
        key_updated: Boolean(apiKey),
      },
    });

    return this.toPublic(saved);
  }

  // Testa com os valores do formulário (ainda não salvos) ou, no que faltar, com a configuração atual
  async test(dto: TestTelemedicineIntegrationDto) {
    const stored = await this.config.getStored();
    const fallback = stored ? null : this.config.getFromEnv();
    const currentUrl = stored?.url ?? fallback?.baseURL;
    const currentKey = stored?.token?.trim() ?? fallback?.apiKey;

    const baseURL = dto.url?.trim() ? parseApiUrl(dto.url) : currentUrl;
    const newKey = parseApiKey(dto.api_key);

    if (
      baseURL &&
      currentUrl &&
      normalizeApiUrl(currentUrl) !== baseURL &&
      !newKey
    ) {
      throw new BadRequestException(
        'Ao testar outra URL, informe também a API key',
      );
    }

    const apiKey = newKey ?? currentKey;

    if (!baseURL || !apiKey) {
      return {
        ok: false,
        reason: 'not_configured' as const,
        message: TEST_MESSAGES.not_configured,
      };
    }

    const result = await this.client.checkStatus({ baseURL, apiKey });

    if (!result.ok) {
      return {
        ok: false,
        reason: result.reason,
        message: TEST_MESSAGES[result.reason],
      };
    }

    if (!result.enabled) {
      return {
        ok: false,
        reason: 'module_disabled' as const,
        message: TEST_MESSAGES.module_disabled,
      };
    }

    return { ok: true, message: TEST_MESSAGES.ok };
  }

  // Modo omitido mantém o atual; CPFs omitidos mantêm a lista atual (null/vazio limpa)
  private parseModeConfig(
    dto: SaveTelemedicineIntegrationDto,
    current: unknown,
  ) {
    const stored = readModeConfig(current);

    if (
      dto.mode !== undefined &&
      !TELEMEDICINE_MODES.includes(dto.mode as TelemedicineMode)
    ) {
      throw new BadRequestException('Situação da teleconsulta inválida');
    }

    let testCpfs = stored.testCpfs;

    if (dto.test_cpfs !== undefined) {
      const { cpfs, invalid, tooMany } = parseCpfInput(dto.test_cpfs);

      if (invalid.length > 0) {
        throw new BadRequestException(`CPF inválido: ${invalid.join(', ')}`);
      }

      if (tooMany) {
        throw new BadRequestException(
          `Informe no máximo ${MAX_TEST_CPFS} CPFs de teste`,
        );
      }

      testCpfs = cpfs;
    }

    return {
      mode: (dto.mode as TelemedicineMode | undefined) ?? stored.mode,
      test_cpfs: testCpfs,
    };
  }

  private parseStatus(value: string | undefined, current?: IntegrationStatus) {
    if (value === undefined) {
      return current ?? IntegrationStatus.ACTIVE;
    }

    if (
      value !== IntegrationStatus.ACTIVE &&
      value !== IntegrationStatus.INACTIVE
    ) {
      throw new BadRequestException('Status inválido');
    }

    return value;
  }

  // A key nunca sai daqui inteira: só o prefixo mascarado e se existe
  private toPublic(integration: Integration) {
    const apiKey = integration.token?.trim();
    const { mode, testCpfs } = readModeConfig(integration.config);

    return {
      configured: true,
      source: 'database' as const,
      url: integration.url,
      default_url: DEFAULT_GHEALTHWAY_API_URL,
      status: integration.status,
      mode,
      test_cpfs: testCpfs,
      has_key: Boolean(apiKey),
      key_preview: apiKey ? maskApiKey(apiKey) : null,
      updated_at: integration.updated_at,
    };
  }
}
