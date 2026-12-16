import { GhealthwayConfigService } from './ghealthway-config.service';

jest.mock('src/prima.service', () => ({ PrismaService: class {} }), {
  virtual: true,
});

const ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ENV };
});

function build(stored: any) {
  const prisma = {
    integration: { findFirst: jest.fn().mockResolvedValue(stored) },
  };

  return { service: new GhealthwayConfigService(prisma as any), prisma };
}

const stored = {
  type: 'TELEMEDICINE',
  status: 'ACTIVE',
  url: 'https://api.ghealthway.com//',
  token: '  ghw_chave_do_banco_123  ',
};

describe('GhealthwayConfigService', () => {
  it('lê a integração do tipo TELEMEDICINE e normaliza URL e key', async () => {
    const { service, prisma } = build(stored);

    await expect(service.resolve()).resolves.toEqual({
      baseURL: 'https://api.ghealthway.com',
      apiKey: 'ghw_chave_do_banco_123',
      source: 'database',
    });
    expect(prisma.integration.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { type: 'TELEMEDICINE' } }),
    );
  });

  it('o banco vence o .env', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://do-env';
    process.env.GHEALTHWAY_API_KEY = 'ghw_do_env';

    expect((await build(stored).service.resolve()).source).toBe('database');
  });

  it('sem cadastro usa o .env', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://do-env/';
    process.env.GHEALTHWAY_API_KEY = ' ghw_do_env ';

    await expect(build(null).service.resolve()).resolves.toEqual({
      baseURL: 'http://do-env',
      apiKey: 'ghw_do_env',
      source: 'env',
    });
  });

  it('sem cadastro e com .env incompleto não há configuração', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://do-env';
    delete process.env.GHEALTHWAY_API_KEY;

    await expect(build(null).service.resolve()).resolves.toBeNull();
  });

  it('cadastro inativo desliga a teleconsulta, mesmo com .env preenchido', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://do-env';
    process.env.GHEALTHWAY_API_KEY = 'ghw_do_env';

    await expect(
      build({ ...stored, status: 'INACTIVE' }).service.resolve(),
    ).resolves.toBeNull();
  });

  it('cadastro sem key não é configuração utilizável', async () => {
    await expect(
      build({ ...stored, token: '  ' }).service.resolve(),
    ).resolves.toBeNull();
    await expect(
      build({ ...stored, token: null }).service.resolve(),
    ).resolves.toBeNull();
  });
});
