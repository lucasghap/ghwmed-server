import { BadRequestException, NotFoundException } from '@nestjs/common';
import { USER_ROLES } from 'src/auth/roles';
import { AdminIntegrationsService } from './admin-integrations.service';
import { AdminTelemedicineIntegrationController } from './admin-telemedicine-integration.controller';
import {
  AdminTelemedicineIntegrationService,
  maskApiKey,
} from './admin-telemedicine-integration.service';

jest.mock('src/prima.service', () => ({ PrismaService: class {} }), {
  virtual: true,
});

const ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ENV };
});

const FULL_KEY = 'ghw_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdef';

const stored = {
  id: 'int-1',
  name: 'Teleconsulta (Ghealthway)',
  type: 'TELEMEDICINE',
  provider: 'ghealthway',
  status: 'ACTIVE',
  url: 'https://api.ghealthway.com',
  token: FULL_KEY,
  updated_at: new Date('2026-12-16T10:00:00Z'),
};

function build(current: any = null, envConfig: any = null) {
  const prisma = {
    integration: {
      create: jest.fn().mockImplementation(async ({ data }) => ({
        id: 'new',
        type: 'TELEMEDICINE',
        ...data,
      })),
      update: jest
        .fn()
        .mockImplementation(async ({ data }) => ({ ...current, ...data })),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const config = {
    getStored: jest.fn().mockResolvedValue(current),
    getFromEnv: jest.fn().mockReturnValue(envConfig),
  };
  const client = {
    checkStatus: jest.fn().mockResolvedValue({ ok: true, enabled: true }),
  };
  const access = { invalidate: jest.fn() };

  return {
    prisma,
    audit,
    config,
    client,
    access,
    service: new AdminTelemedicineIntegrationService(
      prisma as any,
      audit as any,
      config as any,
      client as any,
      access as any,
    ),
  };
}

describe('maskApiKey', () => {
  it('mostra só os 8 primeiros caracteres e a máscara', () => {
    expect(maskApiKey(FULL_KEY)).toBe('ghw_AbCd••••••••');
  });

  it('key curta mostra menos, nunca a maior parte', () => {
    expect(maskApiKey('abcdefghijklmnop')).toBe('abcdefgh••••••••');
    expect(maskApiKey('abcdefgh')).toBe('abcd••••••••');
  });
});

describe('AdminTelemedicineIntegrationService.get', () => {
  it('lê do banco e nunca devolve a key inteira', async () => {
    const result = await build(stored).service.get();

    expect(result).toMatchObject({
      configured: true,
      source: 'database',
      url: 'https://api.ghealthway.com',
      has_key: true,
      key_preview: 'ghw_AbCd••••••••',
    });
    expect(JSON.stringify(result)).not.toContain(FULL_KEY);
    expect(JSON.stringify(result)).not.toContain('token');
  });

  it('sem cadastro e com .env avisa a origem, sem expor a key do .env', async () => {
    const result = await build(null, {
      baseURL: 'http://do-env',
      apiKey: 'ghw_segredo_do_env_123',
      source: 'env',
    }).service.get();

    expect(result).toMatchObject({
      configured: false,
      source: 'env',
      url: 'http://do-env',
      has_key: false,
    });
    expect(JSON.stringify(result)).not.toContain('ghw_segredo_do_env_123');
  });

  it('sem nada configurado sugere a URL padrão', async () => {
    await expect(build(null, null).service.get()).resolves.toMatchObject({
      configured: false,
      source: 'none',
      url: 'https://api.ghealthway.com',
      default_url: 'https://api.ghealthway.com',
    });
  });
});

describe('AdminTelemedicineIntegrationService.save', () => {
  it('cria a integração única com a key e invalida o cache do status', async () => {
    const { service, prisma, access } = build(null);

    const result = await service.save('admin-1', {
      url: 'https://api.ghealthway.com/',
      api_key: FULL_KEY,
    });

    expect(prisma.integration.create.mock.calls[0][0].data).toMatchObject({
      type: 'TELEMEDICINE',
      url: 'https://api.ghealthway.com',
      token: FULL_KEY,
      status: 'ACTIVE',
    });
    expect(access.invalidate).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain(FULL_KEY);
  });

  it('exige a key na primeira vez', async () => {
    await expect(
      build(null).service.save('admin-1', {
        url: 'https://api.ghealthway.com',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('key vazia mantém a atual (não envia token no update)', async () => {
    const { service, prisma } = build(stored);

    await service.save('admin-1', {
      url: 'https://api.ghealthway.com',
      api_key: '   ',
      status: 'INACTIVE',
    });

    const data = prisma.integration.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('token');
    expect(data.status).toBe('INACTIVE');
  });

  it('trocar a URL sem informar a key é recusado (a key atual não vai para outro endereço)', async () => {
    const { service, prisma } = build(stored);

    await expect(
      service.save('admin-1', { url: 'https://outro.example.com' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.integration.update).not.toHaveBeenCalled();
  });

  it('trocar a URL informando a nova key é aceito', async () => {
    const { service, prisma } = build(stored);

    await service.save('admin-1', {
      url: 'https://outro.example.com',
      api_key: 'ghw_outra_chave_valida_1',
    });

    expect(prisma.integration.update.mock.calls[0][0].data.token).toBe(
      'ghw_outra_chave_valida_1',
    );
  });

  it.each([
    ['sem esquema', 'api.ghealthway.com'],
    ['com usuário e senha', 'https://user:pass@api.ghealthway.com'],
    ['com query', 'https://api.ghealthway.com/?x=1'],
    ['esquema inválido', 'ftp://api.ghealthway.com'],
  ])('recusa URL %s', async (_label, url) => {
    await expect(
      build(null).service.save('admin-1', { url, api_key: FULL_KEY }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('em produção exige https', async () => {
    process.env.NODE_ENV = 'production';

    await expect(
      build(null).service.save('admin-1', {
        url: 'http://api.ghealthway.com',
        api_key: FULL_KEY,
      }),
    ).rejects.toThrow('https');
  });

  it('fora de produção aceita http (ambiente local)', async () => {
    process.env.NODE_ENV = 'development';

    await expect(
      build(null).service.save('admin-1', {
        url: 'http://localhost:3333',
        api_key: FULL_KEY,
      }),
    ).resolves.toBeDefined();
  });

  it.each(['curta', 'tem espaço dentro da key valida', 'x'.repeat(300)])(
    'recusa key inválida',
    async (key) => {
      await expect(
        build(null).service.save('admin-1', {
          url: 'https://api.ghealthway.com',
          api_key: key,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('grava o modo e os CPFs de médicos de teste normalizados', async () => {
    const { service, prisma } = build(stored);

    const result: any = await service.save('admin-1', {
      mode: 'test',
      test_cpfs: '149.397.686-94; 52998224725\n14939768694',
    });

    expect(prisma.integration.update.mock.calls[0][0].data.config).toEqual({
      mode: 'test',
      test_cpfs: ['14939768694', '52998224725'],
    });
    expect(result.mode).toBe('test');
    expect(result.test_cpfs).toEqual(['14939768694', '52998224725']);
  });

  it('modo e CPFs omitidos mantêm o que já estava gravado', async () => {
    const { service, prisma } = build({
      ...stored,
      config: { mode: 'live', test_cpfs: ['14939768694'] },
    });

    await service.save('admin-1', { url: 'https://api.ghealthway.com' });

    expect(prisma.integration.update.mock.calls[0][0].data.config).toEqual({
      mode: 'live',
      test_cpfs: ['14939768694'],
    });
  });

  it('recusa modo inválido, CPF inválido e lista grande demais, sem gravar', async () => {
    const { service, prisma } = build(stored);
    const many = Array.from({ length: 51 }, (_, i) => String(10000000000 + i));

    await expect(
      service.save('admin-1', { mode: 'ligado' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.save('admin-1', { mode: 'test', test_cpfs: '111.111.111-11' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.save('admin-1', { mode: 'test', test_cpfs: many.join(',') }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.integration.update).not.toHaveBeenCalled();
  });

  it('sem cadastro a tela vem desligada e sem CPFs', async () => {
    const { service } = build(null);

    await expect(service.get()).resolves.toMatchObject({
      mode: 'off',
      test_cpfs: [],
    });
  });

  it('recusa status inválido', async () => {
    await expect(
      build(stored).service.save('admin-1', { status: 'PAUSED' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('audita sem registrar a key', async () => {
    const { service, audit } = build(null);

    await service.save('admin-1', {
      url: 'https://api.ghealthway.com',
      api_key: FULL_KEY,
    });

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        metadata: expect.objectContaining({
          type: 'TELEMEDICINE',
          key_updated: true,
        }),
      }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(FULL_KEY);
  });
});

describe('AdminTelemedicineIntegrationService.test', () => {
  it('conexão ok', async () => {
    const { service, client } = build(stored);

    await expect(service.test({})).resolves.toMatchObject({ ok: true });
    expect(client.checkStatus).toHaveBeenCalledWith({
      baseURL: 'https://api.ghealthway.com',
      apiKey: FULL_KEY,
    });
  });

  it('módulo desligado no Ghealthway', async () => {
    const { service, client } = build(stored);
    client.checkStatus.mockResolvedValue({ ok: true, enabled: false });

    await expect(service.test({})).resolves.toMatchObject({
      ok: false,
      reason: 'module_disabled',
    });
  });

  it.each(['invalid_key', 'unreachable'])(
    'devolve o motivo %s',
    async (reason) => {
      const { service, client } = build(stored);
      client.checkStatus.mockResolvedValue({ ok: false, reason });

      const result = await service.test({});

      expect(result).toMatchObject({ ok: false, reason });
      expect(result.message).toBeTruthy();
    },
  );

  it('sem URL e key: not_configured, sem chamar o Ghealthway', async () => {
    const { service, client } = build(null, null);

    await expect(service.test({})).resolves.toMatchObject({
      ok: false,
      reason: 'not_configured',
    });
    expect(client.checkStatus).not.toHaveBeenCalled();
  });

  it('testa os valores do formulário antes de salvar', async () => {
    const { service, client } = build(null, null);

    await service.test({ url: 'https://novo.example.com/', api_key: FULL_KEY });

    expect(client.checkStatus).toHaveBeenCalledWith({
      baseURL: 'https://novo.example.com',
      apiKey: FULL_KEY,
    });
  });

  it('outra URL sem key nova é recusado (não envia a key salva para fora)', async () => {
    const { service, client } = build(stored);

    await expect(
      service.test({ url: 'https://outro.example.com' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(client.checkStatus).not.toHaveBeenCalled();
  });
});

describe('AdminTelemedicineIntegrationController', () => {
  it('só admin acessa', () => {
    expect(
      Reflect.getMetadata('roles', AdminTelemedicineIntegrationController),
    ).toEqual([USER_ROLES.ADMIN]);
  });
});

describe('AdminIntegrationsService, Teleconsulta fora do CRUD genérico', () => {
  function buildGeneric(found: any) {
    const prisma = {
      integration: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(found),
      },
    };

    return {
      prisma,
      service: new AdminIntegrationsService(
        prisma as any,
        { record: jest.fn() } as any,
      ),
    };
  }

  it('a listagem exclui o tipo TELEMEDICINE', async () => {
    const { service, prisma } = buildGeneric(null);

    await service.list({});

    expect(prisma.integration.findMany.mock.calls[0][0].where.type).toEqual({
      not: 'TELEMEDICINE',
    });
  });

  it('leitura por id da Teleconsulta responde 404 no CRUD genérico', async () => {
    await expect(
      buildGeneric(stored).service.findById('int-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('não cria integração do tipo TELEMEDICINE pela rota genérica', async () => {
    await expect(
      buildGeneric(null).service.create('admin-1', {
        name: 'x',
        type: 'TELEMEDICINE' as any,
        url: 'https://x.com',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
