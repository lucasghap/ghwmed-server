import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from 'src/prima.service';
import { ConfirmCheckinDto, FindMyShiftsDto, ReadQrDto } from './dto/shifts.dto';
import { GworkService } from './gwork.service';

const MISSING_CPF_MESSAGE =
  'Seu cadastro está sem CPF. Procure a coordenação médica para registrar o plantão.';

/**
 * Ponto de plantão do médico. O Gdoctor só autentica e identifica quem está
 * batendo o ponto; quem conhece a escala, a janela de tolerância e as horas
 * pagas é o Gwork.
 */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gwork: GworkService,
  ) {}

  /** Plantões do médico: o aberto, os escalados do período e o histórico. */
  async findMyShifts(userId: string, { from, to }: FindMyShiftsDto) {
    const cpf = await this.resolveCpf(userId);

    return this.gwork.post('/integration/shifts/me', { cpf, from, to });
  }

  /** Leitura do QR code do totem — faz o check-in ou o check-out. */
  async readQr(userId: string, { token }: ReadQrDto) {
    const cpf = await this.resolveCpf(userId);

    return this.gwork.post('/integration/shifts/read', { cpf, token });
  }

  /** Confirmação do plantão escolhido quando a leitura encontrou mais de um. */
  async confirmCheckin(
    userId: string,
    { readId, occurrenceKey }: ConfirmCheckinDto,
  ) {
    const cpf = await this.resolveCpf(userId);

    return this.gwork.post('/integration/shifts/confirm', {
      cpf,
      readId,
      occurrenceKey,
    });
  }

  /**
   * CPF do usuário autenticado. Nunca aceitamos CPF vindo do cliente: é ele que
   * identifica o prestador no MV, então só o cadastro vale.
   */
  private async resolveCpf(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { cpf: true },
    });

    const cpf = (user?.cpf ?? '').replace(/\D/g, '');

    if (cpf.length !== 11) {
      throw new BadRequestException(MISSING_CPF_MESSAGE);
    }

    return cpf;
  }
}
