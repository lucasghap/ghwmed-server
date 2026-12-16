import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { JwtGuard } from 'src/auth/jwt/jwt-guard';
import { RolesGuard } from 'src/auth/roles.guard';
import { CLINICAL_ROLES } from './clinical-roles';
import { TelemedicineAccessGuard } from './telemedicine-access.guard';
import { TelemedicineController } from './telemedicine.controller';

const ROUTES = [
  'searchPatients',
  'createRoom',
  'listRooms',
  'getRoom',
  'createTicket',
  'endRoom',
] as const;

function buildGuard(user: { role: string; status?: string } | null) {
  const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user) } };

  return new RolesGuard(new Reflector(), prisma as any);
}

function contextFor(route: (typeof ROUTES)[number]) {
  return {
    getHandler: () => TelemedicineController.prototype[route],
    getClass: () => TelemedicineController,
    switchToHttp: () => ({ getRequest: () => ({ user: { sub: 'user-1' } }) }),
  } as any;
}

describe('TelemedicineController', () => {
  it('protege o controller com JwtGuard, RolesGuard e a checagem do módulo', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, TelemedicineController);

    expect(guards).toEqual([JwtGuard, RolesGuard, TelemedicineAccessGuard]);
  });

  it('libera só o papel clínico DOCTOR', () => {
    expect(CLINICAL_ROLES).toEqual(['DOCTOR']);
  });

  describe.each(ROUTES)('%s', (route) => {
    it('libera o médico ativo', async () => {
      const guard = buildGuard({ role: 'DOCTOR', status: 'ACTIVE' });

      await expect(guard.canActivate(contextFor(route))).resolves.toBe(true);
    });

    it('bloqueia o administrador', async () => {
      const guard = buildGuard({ role: 'ADMIN', status: 'ACTIVE' });

      await expect(guard.canActivate(contextFor(route))).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('bloqueia o médico inativo', async () => {
      const guard = buildGuard({ role: 'DOCTOR', status: 'INACTIVE' });

      await expect(guard.canActivate(contextFor(route))).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });
});
