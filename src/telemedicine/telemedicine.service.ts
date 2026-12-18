import { GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { OracleService } from 'src/oracle/oracle.service';
import { PrismaService } from 'src/prima.service';
import { buildGdoctorTheme } from './gdoctor-theme';
import { GhealthwayClient } from './ghealthway.client';
import { GteleClient, GteleRoom } from './gtele.client';

const ACTIVE_ROOM_STATUSES = 'waiting,in_progress';

@Injectable()
export class TelemedicineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gtele: GteleClient,
    private readonly ghealthway: GhealthwayClient,
    private readonly oracle: OracleService,
  ) {}

  async searchPatients(userId: string, search: string) {
    const { patients } = await this.ghealthway.searchPatients(search);

    return patients;
  }

  async createRoom(userId: string, patientId: string) {
    const doctor = await this.findDoctor(userId);
    // Nome e unidade do paciente vêm sempre do Ghealthway, nunca do front
    const patient = await this.ghealthway.getPatient(patientId);

    // Um médico não abre duas salas ativas com o mesmo paciente
    const activeRooms = await this.listRooms(userId);
    const existing = activeRooms.find(
      (room) => room.patient_external_id === patient.id && !room.schedule_id,
    );

    if (existing) {
      return existing;
    }

    return this.gtele.createRoom({
      health_unit_id: patient.health_unit_id,
      patient_external_id: patient.id,
      patient_name: patient.name,
      doctor_external_id: doctor.id,
      doctor_name: doctor.name,
      // O cpf do User é opcional; o gtele-server rejeita null
      doctor_cpf: doctor.cpf ?? undefined,
    });
  }

  // Badge dos agendados: só consulta ids em que o médico é o prestador, para não expor outros agendamentos
  async lookupSchedules(userId: string, scheduleIds: string[]) {
    const doctor = await this.findDoctor(userId);
    const own = await this.findDoctorSchedules(doctor.cpf, scheduleIds);

    if (own.length === 0) {
      return [];
    }

    return this.ghealthway.lookupSchedules(own.map((row) => row.id));
  }

  // Entrada do médico na sala do agendamento. O Ghealthway valida item, janela e paciente.
  async joinSchedule(userId: string, scheduleId: string, returnUrl?: string) {
    const doctor = await this.findDoctor(userId);
    const [schedule] = await this.findDoctorSchedules(doctor.cpf, [scheduleId]);

    // Quem não é o prestador do agendamento recebe 404, sem saber se ele existe
    if (!schedule) {
      throw new NotFoundException({
        statusCode: 404,
        message: 'Agendamento não encontrado',
        reason: 'schedule_not_found',
      });
    }

    if (schedule.status === 'C') {
      throw new GoneException({
        statusCode: 410,
        message: 'Agendamento cancelado',
        reason: 'schedule_canceled',
      });
    }

    const room = await this.ghealthway.joinSchedule(schedule.id, {
      doctor: {
        external_id: doctor.id,
        name: doctor.name,
        cpf: doctor.cpf ?? undefined,
      },
      hr_agenda: schedule.hrAgenda,
    });

    const { ticket, expires_at } = await this.createTicket(
      userId,
      room.id,
      returnUrl,
    );

    return { room_id: room.id, ticket, expires_at };
  }

  private async findDoctorSchedules(
    cpf: string | null,
    scheduleIds: string[],
  ): Promise<{ id: string; hrAgenda: string; status: string }[]> {
    if (!cpf || scheduleIds.length === 0) {
      return [];
    }

    const params: Record<string, string> = { cpf };
    const placeholders = scheduleIds.map((id, index) => {
      params[`id${index}`] = String(id).trim();

      return `:id${index}`;
    });

    return this.oracle.query(
      `
      SELECT
        to_char(a.cd_it_agenda_central) "id",
        to_char(a.hr_agenda, 'yyyy-mm-dd hh24:mi') "hrAgenda",
        a.tp_situacao "status"
      FROM dbamv.it_agenda_central a,
        dbamv.agenda_central c,
        dbamv.prestador d
      WHERE a.cd_agenda_central = c.cd_agenda_central
      AND c.cd_prestador = d.cd_prestador
      AND d.nr_cpf_cgc = :cpf
      AND a.cd_it_agenda_central IN (${placeholders.join(', ')})
    `,
      params,
    );
  }

  listRooms(userId: string) {
    return this.gtele.listRooms({
      doctor_external_id: userId,
      status: ACTIVE_ROOM_STATUSES,
    });
  }

  getRoom(userId: string, roomId: string) {
    return this.findOwnRoom(userId, roomId);
  }

  async createTicket(userId: string, roomId: string, returnUrl?: string) {
    const [doctor, room] = await Promise.all([
      this.findDoctor(userId),
      this.findOwnRoom(userId, roomId),
    ]);
    // Só depois de confirmar que a sala é do médico
    const branding = await this.prisma.platformSettings.findUnique({
      where: { id: 'default' },
      select: {
        primary_color: true,
        secondary_color: true,
        header_logo_path: true,
      },
    });

    return this.gtele.createTicket(room.id, {
      role: 'doctor',
      identity: doctor.id,
      name: doctor.name,
      theme: buildGdoctorTheme(branding),
      return_url: returnUrl,
    });
  }

  async endRoom(userId: string, roomId: string) {
    const room = await this.findOwnRoom(userId, roomId);

    return this.gtele.endRoom(room.id);
  }

  private async findDoctor(userId: string) {
    const doctor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, cpf: true },
    });

    if (!doctor) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return doctor;
  }

  // Sala de outro médico responde 404, para não revelar que ela existe
  private async findOwnRoom(
    userId: string,
    roomId: string,
  ): Promise<GteleRoom> {
    const room = await this.gtele.getRoom(roomId);

    if (room.doctor_external_id !== userId) {
      throw new NotFoundException('Sala não encontrada');
    }

    return room;
  }
}
