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

function buildAccess(checkStatus: jest.Mock) {
  return new TelemedicineAccessService({ checkStatus } as any);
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

  function buildGuard(result: object) {
    return new TelemedicineAccessGuard(
      new Reflector(),
      buildAccess(jest.fn().mockResolvedValue(result)),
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

  describe('médico testador', () => {
    const original = process.env.GTELE_TESTER_USER_IDS;

    afterEach(() => {
      process.env.GTELE_TESTER_USER_IDS = original;
    });

    it('passa com o módulo desligado, sem consultar o Ghealthway', async () => {
      process.env.GTELE_TESTER_USER_IDS = 'outro, doctor-1';
      const status = jest.fn().mockResolvedValue(moduleOff);
      const guard = new TelemedicineAccessGuard(
        new Reflector(),
        buildAccess(status),
      );

      await expect(guard.canActivate(contextFor('createRoom'))).resolves.toBe(
        true,
      );
      expect(status).not.toHaveBeenCalled();
    });

    it('quem não está na lista continua bloqueado', async () => {
      process.env.GTELE_TESTER_USER_IDS = 'outro';

      await expect(
        buildGuard(moduleOff).canActivate(contextFor('createRoom')),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('o resultado do testador não vaza para os demais pelo cache', async () => {
      process.env.GTELE_TESTER_USER_IDS = 'doctor-1';
      const access = buildAccess(jest.fn().mockResolvedValue(moduleOff));

      await expect(access.isEnabled('doctor-1')).resolves.toBe(true);
      await expect(access.isEnabled('doctor-2')).resolves.toBe(false);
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
