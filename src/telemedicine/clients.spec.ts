import {
  BadGatewayException,
  GoneException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios from 'axios';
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

describe('GhealthwayClient', () => {
  it('responde 503 quando a integração não está configurada', async () => {
    delete process.env.GHEALTHWAY_API_URL;
    delete process.env.GHEALTHWAY_API_KEY;

    await expect(
      new GhealthwayClient().searchPatients('dan'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('envia o id do médico no header só quando ele é informado', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://localhost:3333';
    process.env.GHEALTHWAY_API_KEY = 'ghw_chave';
    request.mockResolvedValue({ data: { patients: [] } });
    const client = new GhealthwayClient();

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

  it('consulta se o módulo GTele está habilitado na unidade da API key', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://localhost:3333';
    process.env.GHEALTHWAY_API_KEY = 'ghw_chave';
    request.mockResolvedValueOnce({ data: { enabled: true } });

    await expect(new GhealthwayClient().getGteleStatus()).resolves.toEqual({
      enabled: true,
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/gtele/integration/status',
        headers: { 'x-api-key': 'ghw_chave' },
      }),
    );
  });

  it('busca pacientes com a API key da unidade e mapeia 404', async () => {
    process.env.GHEALTHWAY_API_URL = 'http://localhost:3333';
    process.env.GHEALTHWAY_API_KEY = 'ghw_chave';
    const client = new GhealthwayClient();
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
