import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ALLOW_WHEN_DISABLED_KEY,
  TelemedicineAccessGuard,
} from './telemedicine-access.guard';
import { TelemedicineAccessService } from './telemedicine-access.service';
import { TelemedicineController } from './telemedicine.controller';

jest.mock('src/prima.service', () => ({ PrismaService: class {} }), {
  virtual: true,
});

const enabled = { ok: true, enabled: true };
const moduleOff = { ok: true, enabled: false };
const failure = (reason: string) => ({ ok: false, reason });

const DOCTOR_CPF = '14939768694';

// `integration` é o que o admin gravou (null = sem cadastro, só .env); `cpf` é o CPF do médico logado
function buildAccess(
  checkStatus: jest.Mock,
  integration: any = { config: { mode: 'live' } },
  cpf: string | null = DOCTOR_CPF,
) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue({ cpf }) },
  };

  return new TelemedicineAccessService(
    { checkStatus } as any,
    { getStored: jest.fn().mockResolvedValue(integration) } as any,
    prisma as any,
  );
}

function contextFor(route: keyof TelemedicineController, userId = 'doctor-1') {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user: { sub: userId } }) }),
    getHandler: () => TelemedicineController.prototype[route],
    getClass: () => TelemedicineController,
  } as any;
}

describe('TelemedicineAccessService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('guarda a resposta em memória por 30 segundos', async () => {
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(Date.parse('2026-12-15T12:00:00Z'));
    const status = jest.fn().mockResolvedValue(enabled);
    const access = buildAccess(status);

    await access.getAccess();
    await access.getAccess();
    expect(status).toHaveBeenCalledTimes(1);

    now.mockReturnValue(Date.parse('2026-12-15T12:00:31Z'));
    await access.getAccess();
    expect(status).toHaveBeenCalledTimes(2);
  });

  it('habilitado: enabled true, sem motivo', async () => {
    await expect(
      buildAccess(jest.fn().mockResolvedValue(enabled)).getAccess(),
    ).resolves.toEqual({
      enabled: true,
    });
  });

  it('isEnabled reflete o resultado do status', async () => {
    await expect(
      buildAccess(jest.fn().mockResolvedValue(enabled)).isEnabled(),
    ).resolves.toBe(true);
    await expect(
      buildAccess(jest.fn().mockResolvedValue(moduleOff)).isEnabled(),
    ).resolves.toBe(false);
  });

  it('módulo desligado no Ghealthway: reason module_disabled (e guarda no cache)', async () => {
    const status = jest.fn().mockResolvedValue(moduleOff);
    const access = buildAccess(status);

    await expect(access.getAccess()).resolves.toEqual({
      enabled: false,
      reason: 'module_disabled',
    });
    await access.getAccess();
    expect(status).toHaveBeenCalledTimes(1);
  });

  it('sem integração configurada: reason not_configured, sem cache', async () => {
    const status = jest.fn().mockResolvedValue(failure('not_configured'));
    const access = buildAccess(status);

    await expect(access.getAccess()).resolves.toEqual({
      enabled: false,
      reason: 'not_configured',
    });
    await access.getAccess();
    expect(status).toHaveBeenCalledTimes(2);
  });

  it('key recusada é configuração errada: reason not_configured', async () => {
    const access = buildAccess(
      jest.fn().mockResolvedValue(failure('invalid_key')),
    );

    await expect(access.getAccess()).resolves.toEqual({
      enabled: false,
      reason: 'not_configured',
    });
  });

  it('Ghealthway fora do ar: reason ghealthway_unreachable, sem cache', async () => {
    const status = jest
      .fn()
      .mockResolvedValueOnce(failure('unreachable'))
      .mockResolvedValueOnce(enabled);
    const access = buildAccess(status);

    await expect(access.getAccess()).resolves.toEqual({
      enabled: false,
      reason: 'ghealthway_unreachable',
    });
    await expect(access.getAccess()).resolves.toEqual({ enabled: true });
  });

  it('invalidate() descarta o status guardado (salvar a integração no admin)', async () => {
    const status = jest
      .fn()
      .mockResolvedValueOnce(moduleOff)
      .mockResolvedValueOnce(enabled);
    const access = buildAccess(status);

    await expect(access.isEnabled()).resolves.toBe(false);
    access.invalidate();
    await expect(access.isEnabled()).resolves.toBe(true);
    expect(status).toHaveBeenCalledTimes(2);
  });
});

describe('TelemedicineAccessGuard', () => {
  const routes = [
    'searchPatients',
    'createRoom',
    'listRooms',
    'getRoom',
    'createTicket',
    'endRoom',
  ] as const;

  function buildGuard(result: object, integration?: any) {
    return new TelemedicineAccessGuard(
      new Reflector(),
      buildAccess(jest.fn().mockResolvedValue(result), integration),
    );
  }

  it.each(routes)('%s: libera com o módulo habilitado', async (route) => {
    await expect(
      buildGuard(enabled).canActivate(contextFor(route)),
    ).resolves.toBe(true);
  });

  it.each(routes)(
    '%s: bloqueia (403) com o módulo desabilitado',
    async (route) => {
      await expect(
        buildGuard(moduleOff).canActivate(contextFor(route)),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it('o 403 leva o motivo para o front', async () => {
    const error: any = await buildGuard(moduleOff)
      .canActivate(contextFor('listRooms'))
      .catch((e) => e);
    const notConfigured: any = await buildGuard(failure('not_configured'))
      .canActivate(contextFor('listRooms'))
      .catch((e) => e);

    expect(error.getResponse()).toMatchObject({ reason: 'module_disabled' });
    expect(notConfigured).toBeInstanceOf(ForbiddenException);
    expect(notConfigured.getResponse()).toMatchObject({
      reason: 'not_configured',
    });
  });

  it('Ghealthway fora do ar bloqueia (falha fechada) com 503 e o motivo', async () => {
    const error: any = await buildGuard(failure('unreachable'))
      .canActivate(contextFor('listRooms'))
      .catch((e) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getResponse()).toMatchObject({
      reason: 'ghealthway_unreachable',
    });
  });

  describe('modo da integração no GDoctor', () => {
    const withMode = (config: object) => ({ config });

    it('desligado: bloqueia e nem consulta o Ghealthway', async () => {
      const status = jest.fn().mockResolvedValue(enabled);
      const access = buildAccess(status, withMode({ mode: 'off' }));

      await expect(access.getAccess('doctor-1')).resolves.toEqual({
        enabled: false,
        reason: 'module_disabled',
      });
      expect(status).not.toHaveBeenCalled();
    });

    it('sem modo gravado a teleconsulta fica desligada', async () => {
      await expect(
        buildAccess(
          jest.fn().mockResolvedValue(enabled),
          withMode({}),
        ).isEnabled('doctor-1'),
      ).resolves.toBe(false);
    });

    it('em teste: só o médico cujo CPF está na lista (com Ghealthway liberado)', async () => {
      const config = withMode({ mode: 'test', test_cpfs: [DOCTOR_CPF] });

      await expect(
        buildAccess(jest.fn().mockResolvedValue(enabled), config).getAccess(
          'doctor-1',
        ),
      ).resolves.toEqual({ enabled: true });
      await expect(
        buildAccess(
          jest.fn().mockResolvedValue(enabled),
          config,
          '52998224725',
        ).getAccess('doctor-2'),
      ).resolves.toEqual({ enabled: false, reason: 'not_in_test_list' });
      await expect(
        buildAccess(
          jest.fn().mockResolvedValue(enabled),
          config,
          null,
        ).getAccess('doctor-3'),
      ).resolves.toEqual({ enabled: false, reason: 'not_in_test_list' });
    });

    it('em teste sem usuário identificado: bloqueia', async () => {
      await expect(
        buildAccess(
          jest.fn().mockResolvedValue(enabled),
          withMode({ mode: 'test', test_cpfs: [DOCTOR_CPF] }),
        ).getAccess(undefined),
      ).resolves.toMatchObject({ reason: 'not_in_test_list' });
    });

    it('liberado no GDoctor mas desligado no Ghealthway: bloqueia (os dois lados precisam permitir)', async () => {
      await expect(
        buildAccess(
          jest.fn().mockResolvedValue(moduleOff),
          withMode({ mode: 'live' }),
        ).getAccess('doctor-1'),
      ).resolves.toEqual({ enabled: false, reason: 'module_disabled' });
    });

    it('a resposta do Ghealthway em cache não libera quem está fora da lista de teste', async () => {
      const status = jest.fn().mockResolvedValue(enabled);
      const prisma = {
        user: {
          findUnique: jest
            .fn()
            .mockResolvedValueOnce({ cpf: DOCTOR_CPF })
            .mockResolvedValueOnce({ cpf: '52998224725' }),
        },
      };
      const access = new TelemedicineAccessService(
        { checkStatus: status } as any,
        {
          getStored: jest.fn().mockResolvedValue({
            config: { mode: 'test', test_cpfs: [DOCTOR_CPF] },
          }),
        } as any,
        prisma as any,
      );

      await expect(access.isEnabled('doctor-1')).resolves.toBe(true);
      await expect(access.isEnabled('doctor-2')).resolves.toBe(false);
    });

    it('sem integração cadastrada (.env do grday): o Ghealthway decide', async () => {
      await expect(
        buildAccess(jest.fn().mockResolvedValue(enabled), null).isEnabled(),
      ).resolves.toBe(true);
    });
  });

  it('mensagem de quem não está na lista de teste', async () => {
    const error: any = await buildGuard(
      { ok: true, enabled: true },
      {
        config: { mode: 'test', test_cpfs: [] },
      },
    )
      .canActivate(contextFor('listRooms'))
      .catch((e) => e);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({
      reason: 'not_in_test_list',
      message: expect.stringContaining('lista de teste'),
    });
  });

  it('a rota de acesso responde mesmo com o módulo desabilitado', async () => {
    expect(
      Reflect.getMetadata(
        ALLOW_WHEN_DISABLED_KEY,
        TelemedicineController.prototype.getAccess,
      ),
    ).toBe(true);
    await expect(
      buildGuard(moduleOff).canActivate(contextFor('getAccess')),
    ).resolves.toBe(true);
  });
});
