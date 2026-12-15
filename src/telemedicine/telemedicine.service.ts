import { Injectable, NotFoundException } from '@nestjs/common';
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
  ) {}

  async searchPatients(userId: string, search: string) {
    const { patients } = await this.ghealthway.searchPatients(search, userId);

    return patients;
  }

  async createRoom(userId: string, patientId: string) {
    const doctor = await this.findDoctor(userId);
    // Nome e unidade do paciente vêm sempre do Ghealthway, nunca do front
    const patient = await this.ghealthway.getPatient(patientId, userId);

    // Um médico não abre duas salas ativas com o mesmo paciente
    const activeRooms = await this.listRooms(userId);
    const existing = activeRooms.find(
      (room) => room.patient_external_id === patient.id,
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
