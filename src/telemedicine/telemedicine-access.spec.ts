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

function buildAccess(status: jest.Mock) {
  return new TelemedicineAccessService({ getGteleStatus: status } as any);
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
    const status = jest.fn().mockResolvedValue({ enabled: true });
    const access = buildAccess(status);

    await access.isEnabled();
    await access.isEnabled();
    expect(status).toHaveBeenCalledTimes(1);

    now.mockReturnValue(Date.parse('2026-12-15T12:00:31Z'));
    await access.isEnabled();
    expect(status).toHaveBeenCalledTimes(2);
  });

  it('só considera habilitado quando o Ghealthway responde enabled true', async () => {
    const access = buildAccess(jest.fn().mockResolvedValue({ enabled: 'sim' }));

    await expect(access.isEnabled()).resolves.toBe(false);
  });

  it('não guarda erro: falha fechada e tenta de novo na próxima', async () => {
    const status = jest
      .fn()
      .mockRejectedValueOnce(new ServiceUnavailableException())
      .mockResolvedValueOnce({ enabled: true });
    const access = buildAccess(status);

    await expect(access.isEnabled()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(access.isEnabled()).resolves.toBe(true);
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

  function buildGuard(enabled: boolean | Error) {
    const status = jest.fn();
    if (enabled instanceof Error) status.mockRejectedValue(enabled);
    else status.mockResolvedValue({ enabled });

    return new TelemedicineAccessGuard(new Reflector(), buildAccess(status));
  }

  it.each(routes)('%s: libera com o módulo habilitado', async (route) => {
    await expect(buildGuard(true).canActivate(contextFor(route))).resolves.toBe(
      true,
    );
  });

  it.each(routes)('%s: bloqueia com o módulo desabilitado', async (route) => {
    await expect(
      buildGuard(false).canActivate(contextFor(route)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('bloqueia (falha fechada) quando o Ghealthway está fora', async () => {
    const guard = buildGuard(new ServiceUnavailableException());

    await expect(
      guard.canActivate(contextFor('listRooms')),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  describe('médico testador', () => {
    const original = process.env.GTELE_TESTER_USER_IDS;

    afterEach(() => {
      process.env.GTELE_TESTER_USER_IDS = original;
    });

    it('passa com o módulo desligado, sem consultar o Ghealthway', async () => {
      process.env.GTELE_TESTER_USER_IDS = 'outro, doctor-1';
      const status = jest.fn().mockResolvedValue({ enabled: false });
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
        buildGuard(false).canActivate(contextFor('createRoom')),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('o resultado do testador não vaza para os demais pelo cache', async () => {
      process.env.GTELE_TESTER_USER_IDS = 'doctor-1';
      const access = buildAccess(
        jest.fn().mockResolvedValue({ enabled: false }),
      );

      await expect(access.isEnabled('doctor-1')).resolves.toBe(true);
      await expect(access.isEnabled('doctor-2')).resolves.toBe(false);
    });
  });

  it('a rota de acesso responde mesmo com o módulo desabilitado', async () => {
    const guard = buildGuard(false);

    expect(
      Reflect.getMetadata(
        ALLOW_WHEN_DISABLED_KEY,
        TelemedicineController.prototype.getAccess,
      ),
    ).toBe(true);
    await expect(guard.canActivate(contextFor('getAccess'))).resolves.toBe(
      true,
    );
  });
});
