import { NotFoundException } from '@nestjs/common';
import { TelemedicineService } from './telemedicine.service';

jest.mock('src/prima.service', () => ({ PrismaService: class {} }), {
  virtual: true,
});

const doctor = { id: 'doctor-1', name: 'Dra. Ana', cpf: '11122233344' };
const patient = {
  id: 'patient-1',
  name: 'Daniel Antunes',
  cpf_masked: '***.456.789-**',
  health_unit_id: 'unit-1',
};
const room = (overrides = {}) => ({
  id: 'room-1',
  health_unit_id: 'unit-1',
  patient_external_id: 'patient-1',
  patient_name: 'Daniel Antunes',
  doctor_external_id: 'doctor-1',
  doctor_name: 'Dra. Ana',
  status: 'waiting',
  started_at: null,
  ended_at: null,
  created_at: '2026-12-15T12:00:00.000Z',
  ...overrides,
});

function setup() {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(doctor) },
    platformSettings: {
      findUnique: jest.fn().mockResolvedValue({
        primary_color: '#0A84FF',
        secondary_color: '#12AB34',
        header_logo_path: null,
      }),
    },
  };
  const gtele = {
    createRoom: jest.fn().mockResolvedValue(room()),
    listRooms: jest.fn().mockResolvedValue([]),
    getRoom: jest.fn().mockResolvedValue(room()),
    createTicket: jest.fn().mockResolvedValue({ ticket: 't', expires_at: 'x' }),
    endRoom: jest.fn().mockResolvedValue(room({ status: 'ended' })),
  };
  const ghealthway = {
    searchPatients: jest.fn().mockResolvedValue({
      health_unit_id: 'unit-1',
      patients: [{ id: 'patient-1', name: 'Daniel', cpf_masked: '***' }],
    }),
    getPatient: jest.fn().mockResolvedValue(patient),
    joinSchedule: jest.fn().mockResolvedValue(room({ id: 'room-7' })),
    lookupSchedules: jest.fn().mockResolvedValue([]),
  };
  const oracle = {
    query: jest
      .fn()
      .mockResolvedValue([
        { id: 'sch-1', hrAgenda: '2026-12-18 14:00', status: 'A' },
      ]),
  };
  const service = new TelemedicineService(
    prisma as any,
    gtele as any,
    ghealthway as any,
    oracle as any,
  );

  return { service, prisma, gtele, ghealthway, oracle };
}

describe('TelemedicineService', () => {
  it('devolve só a lista de pacientes da busca', async () => {
    const { service } = setup();

    await expect(service.searchPatients('doctor-1', 'dan')).resolves.toEqual([
      { id: 'patient-1', name: 'Daniel', cpf_masked: '***' },
    ]);
  });

  it('cria a sala com nome e unidade do Ghealthway e dados do médico logado', async () => {
    const { service, gtele, ghealthway } = setup();

    await service.createRoom('doctor-1', 'patient-1');

    expect(ghealthway.getPatient).toHaveBeenCalledWith('patient-1');
    expect(gtele.createRoom).toHaveBeenCalledWith({
      health_unit_id: 'unit-1',
      patient_external_id: 'patient-1',
      patient_name: 'Daniel Antunes',
      doctor_external_id: 'doctor-1',
      doctor_name: 'Dra. Ana',
      doctor_cpf: '11122233344',
    });
  });

  it('não envia doctor_cpf quando o médico não tem CPF cadastrado', async () => {
    const { service, prisma, gtele } = setup();
    prisma.user.findUnique.mockResolvedValue({ ...doctor, cpf: null });

    await service.createRoom('doctor-1', 'patient-1');

    expect(gtele.createRoom).toHaveBeenCalledWith(
      expect.objectContaining({ doctor_cpf: undefined }),
    );
  });

  it('reaproveita a sala ativa do mesmo paciente em vez de criar outra', async () => {
    const { service, gtele } = setup();
    gtele.listRooms.mockResolvedValue([room({ id: 'room-9' })]);

    const result = await service.createRoom('doctor-1', 'patient-1');

    expect(result.id).toBe('room-9');
    expect(gtele.createRoom).not.toHaveBeenCalled();
  });

  it('lista só as salas ativas do próprio médico', async () => {
    const { service, gtele } = setup();

    await service.listRooms('doctor-1');

    expect(gtele.listRooms).toHaveBeenCalledWith({
      doctor_external_id: 'doctor-1',
      status: 'waiting,in_progress',
    });
  });

  it('responde 404 para sala de outro médico em todas as rotas de sala', async () => {
    const { service, gtele } = setup();
    gtele.getRoom.mockResolvedValue(room({ doctor_external_id: 'doctor-2' }));

    await expect(service.getRoom('doctor-1', 'room-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.createTicket('doctor-1', 'room-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.endRoom('doctor-1', 'room-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(gtele.createTicket).not.toHaveBeenCalled();
    expect(gtele.endRoom).not.toHaveBeenCalled();
  });

  it('gera o ticket do médico com o tema gdoctor e a return_url informada', async () => {
    const { service, gtele } = setup();

    await service.createTicket(
      'doctor-1',
      'room-1',
      'http://localhost:3400/telemedicine',
    );

    expect(gtele.createTicket).toHaveBeenCalledWith('room-1', {
      role: 'doctor',
      identity: 'doctor-1',
      name: 'Dra. Ana',
      theme: {
        kind: 'gdoctor',
        primary_color: '#0A84FF',
        secondary_color: '#12AB34',
      },
      return_url: 'http://localhost:3400/telemedicine',
    });
  });

  it('não busca o branding quando a sala é de outro médico', async () => {
    const { service, prisma, gtele } = setup();
    gtele.getRoom.mockResolvedValue(room({ doctor_external_id: 'doctor-2' }));

    await expect(
      service.createTicket('doctor-1', 'room-1'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.platformSettings.findUnique).not.toHaveBeenCalled();
  });

  it('usa o tema padrão do gdoctor quando não há branding configurado', async () => {
    const { service, prisma, gtele } = setup();
    prisma.platformSettings.findUnique.mockResolvedValue(null);

    await service.createTicket('doctor-1', 'room-1');

    expect(gtele.createTicket.mock.calls[0][1].theme).toEqual({
      kind: 'gdoctor',
    });
  });

  it('encerra a sala do próprio médico', async () => {
    const { service, gtele } = setup();

    await service.endRoom('doctor-1', 'room-1');

    expect(gtele.endRoom).toHaveBeenCalledWith('room-1');
  });
});

describe('TelemedicineService, agendamentos de teleconsulta', () => {
  it('médico entra na sala do agendamento e recebe o ticket', async () => {
    const { service, ghealthway, gtele } = setup();

    const result = await service.joinSchedule('doctor-1', 'sch-1');

    expect(ghealthway.joinSchedule).toHaveBeenCalledWith('sch-1', {
      doctor: { external_id: 'doctor-1', name: 'Dra. Ana', cpf: '11122233344' },
      hr_agenda: '2026-12-18 14:00',
    });
    expect(gtele.getRoom).toHaveBeenCalledWith('room-7');
    expect(result.room_id).toBe('room-7');
  });

  it('quem não é o prestador do agendamento recebe 404 sem chamar o Ghealthway', async () => {
    const { service, ghealthway, oracle } = setup();
    oracle.query.mockResolvedValue([]);

    await expect(
      service.joinSchedule('doctor-1', 'sch-9'),
    ).rejects.toMatchObject({
      status: 404,
    });
    expect(ghealthway.joinSchedule).not.toHaveBeenCalled();
  });

  it('agendamento cancelado no MV responde 410', async () => {
    const { service, oracle } = setup();
    oracle.query.mockResolvedValue([
      { id: 'sch-1', hrAgenda: '2026-12-18 14:00', status: 'C' },
    ]);

    await expect(
      service.joinSchedule('doctor-1', 'sch-1'),
    ).rejects.toMatchObject({
      status: 410,
    });
  });

  it('o lookup só consulta ids em que o médico é prestador', async () => {
    const { service, ghealthway } = setup();

    await service.lookupSchedules('doctor-1', ['sch-1', 'sch-2']);

    expect(ghealthway.lookupSchedules).toHaveBeenCalledWith(['sch-1']);
  });

  it('sem CPF o médico não vê agendamentos', async () => {
    const { service, prisma, ghealthway } = setup();
    prisma.user.findUnique.mockResolvedValue({ ...doctor, cpf: null });

    await expect(
      service.lookupSchedules('doctor-1', ['sch-1']),
    ).resolves.toEqual([]);
    expect(ghealthway.lookupSchedules).not.toHaveBeenCalled();
  });
});
