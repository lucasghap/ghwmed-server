import {
  BadGatewayException,
  GoneException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios from 'axios';
import { GhealthwayConfigService } from './ghealthway-config.service';
import { GhealthwayClient } from './ghealthway.client';
import { GteleClient } from './gtele.client';

jest.mock('axios');
const request = axios.request as unknown as jest.Mock;
const ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ENV };
  request.mockReset();
});

describe('GteleClient', () => {
  it('responde 503 quando a integração não está configurada', async () => {
    delete process.env.GTELE_API_URL;
    delete process.env.GTELE_API_KEY;

    await expect(new GteleClient().getRoom('r1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('envia a API key no header e remove a barra final da URL', async () => {
    process.env.GTELE_API_URL = 'http://localhost:3340/';
    process.env.GTELE_API_KEY = 'segredo';
    request.mockResolvedValue({ data: { id: 'r1' } });

    await new GteleClient().getRoom('r1');

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: 'http://localhost:3340',
        url: '/integration/rooms/r1',
        headers: { 'x-api-key': 'segredo' },
      }),
    );
  });

  it('mapeia 404, 410 e falhas do gtele-server', async () => {
    process.env.GTELE_API_URL = 'http://localhost:3340';
    process.env.GTELE_API_KEY = 'segredo';
    const client = new GteleClient();

    request.mockRejectedValueOnce({ response: { status: 404, data: {} } });
    await expect(client.getRoom('r1')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    request.mockRejectedValueOnce({ response: { status: 410, data: {} } });
    await expect(client.getRoom('r1')).rejects.toBeInstanceOf(GoneException);

    request.mockRejectedValueOnce(new Error('timeout'));
    await expect(client.getRoom('r1')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});

function buildGhealthwayClient(stored: any = null) {
  const prisma = {
    integration: { findFirst: jest.fn().mockResolvedValue(stored) },
  };
  const client = new GhealthwayClient(
    new GhealthwayConfigService(prisma as any),
  );

  return { client, prisma };
}

const storedIntegration = {
  id: 'int-1',
  type: 'TELEMEDICINE',
  status: 'ACTIVE',
  url: 'https://ghw.example.com/',
  token: 'ghw_banco_chave_longa_123',
};

describe('GhealthwayClient', () => {
  it('responde 503 quando a integração não está configurada', async () => {
    delete process.env.GHEALTHWAY_API_URL;
    delete process.env.GHEALTHWAY_API_KEY;

    await expect(
      buildGhealthwayClient().client.searchPatients('dan'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('lê URL e API key da integração cadastrada no banco', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://do-env';
    process.env.GHEALTHWAY_API_KEY = 'ghw_do_env';
    request.mockResolvedValueOnce({ data: { patients: [] } });

    await buildGhealthwayClient(storedIntegration).client.searchPatients('dan');

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: 'https://ghw.example.com',
        headers: { 'x-api-key': 'ghw_banco_chave_longa_123' },
      }),
    );
  });

  it('sem cadastro no banco cai no .env (grday)', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://do-env/';
    process.env.GHEALTHWAY_API_KEY = 'ghw_do_env';
    request.mockResolvedValueOnce({ data: { patients: [] } });

    await buildGhealthwayClient(null).client.searchPatients('dan');

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: 'http://do-env',
        headers: { 'x-api-key': 'ghw_do_env' },
      }),
    );
  });

  it('integração cadastrada e inativa não volta para o .env', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://do-env';
    process.env.GHEALTHWAY_API_KEY = 'ghw_do_env';
    const { client } = buildGhealthwayClient({
      ...storedIntegration,
      status: 'INACTIVE',
    });

    await expect(client.searchPatients('dan')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('envia o id do médico no header só quando ele é informado', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://localhost:3333';
    process.env.GHEALTHWAY_API_KEY = 'ghw_chave';
    request.mockResolvedValue({ data: { patients: [] } });
    const { client } = buildGhealthwayClient();

    await client.searchPatients('dan', 'doctor-1');
    await client.getPatient('p1');

    expect(request.mock.calls[0][0].headers).toEqual({
      'x-api-key': 'ghw_chave',
      'x-gtele-actor-id': 'doctor-1',
    });
    expect(request.mock.calls[1][0].headers).toEqual({
      'x-api-key': 'ghw_chave',
    });
  });

  describe('checkStatus', () => {
    it('consulta se o módulo GTele está habilitado na unidade da API key', async () => {
      process.env.GHEALTHWAY_API_URL = 'http://localhost:3333';
      process.env.GHEALTHWAY_API_KEY = 'ghw_chave';
      request.mockResolvedValueOnce({ data: { enabled: true } });

      await expect(
        buildGhealthwayClient().client.checkStatus(),
      ).resolves.toEqual({
        ok: true,
        enabled: true,
      });
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          url: '/gtele/integration/status',
          headers: { 'x-api-key': 'ghw_chave' },
          maxRedirects: 0,
        }),
      );
    });

    it('módulo desligado vem como ok com enabled false', async () => {
      process.env.GHEALTHWAY_API_URL = 'http://localhost:3333';
      process.env.GHEALTHWAY_API_KEY = 'ghw_chave';
      request.mockResolvedValueOnce({ data: { enabled: false } });

      await expect(
        buildGhealthwayClient().client.checkStatus(),
      ).resolves.toEqual({
        ok: true,
        enabled: false,
      });
    });

    it('sem configuração: not_configured, sem chamar o Ghealthway', async () => {
      delete process.env.GHEALTHWAY_API_URL;
      delete process.env.GHEALTHWAY_API_KEY;

      await expect(
        buildGhealthwayClient().client.checkStatus(),
      ).resolves.toEqual({
        ok: false,
        reason: 'not_configured',
      });
      expect(request).not.toHaveBeenCalled();
    });

    it.each([401, 403])('HTTP %i: key recusada', async (status) => {
      request.mockRejectedValueOnce({ response: { status } });

      await expect(
        buildGhealthwayClient(storedIntegration).client.checkStatus(),
      ).resolves.toEqual({ ok: false, reason: 'invalid_key' });
    });

    it('sem resposta ou erro do servidor: unreachable', async () => {
      const { client } = buildGhealthwayClient(storedIntegration);

      request.mockRejectedValueOnce(new Error('ECONNREFUSED'));
      await expect(client.checkStatus()).resolves.toEqual({
        ok: false,
        reason: 'unreachable',
      });

      request.mockRejectedValueOnce({ response: { status: 502 } });
      await expect(client.checkStatus()).resolves.toEqual({
        ok: false,
        reason: 'unreachable',
      });
    });

    it('testa URL e key informadas sem ler a configuração salva', async () => {
      request.mockResolvedValueOnce({ data: { enabled: true } });
      const { client, prisma } = buildGhealthwayClient(storedIntegration);

      await client.checkStatus({
        baseURL: 'https://novo.example.com',
        apiKey: 'ghw_nova',
      });

      expect(prisma.integration.findFirst).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          baseURL: 'https://novo.example.com',
          headers: { 'x-api-key': 'ghw_nova' },
        }),
      );
    });
  });

  it('busca pacientes com a API key da unidade e mapeia 404', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://localhost:3333';
    process.env.GHEALTHWAY_API_KEY = 'ghw_chave';
    const { client } = buildGhealthwayClient();
    request.mockResolvedValueOnce({
      data: { health_unit_id: 'u', patients: [] },
    });

    await client.searchPatients('dan');

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/gtele/integration/patients',
        params: { search: 'dan' },
        headers: { 'x-api-key': 'ghw_chave' },
      }),
    );

    request.mockRejectedValueOnce({ response: { status: 404 } });
    await expect(client.getPatient('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
