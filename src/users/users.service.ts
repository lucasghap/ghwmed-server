import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import { AuthService } from 'src/auth/auth.service';
import { LOGIN_LIMIT, LoginAttemptsService } from 'src/auth/login-attempts.service';
import { OracleService } from 'src/oracle/oracle.service';
import { PrismaService } from 'src/prima.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

interface ProviderMv {
  id: number
  cpf: string | number | null
  name: string
}

/** MV stores the CPF as a number, so leading zeros are gone. */
function normalizeCpf(value: string | number | null | undefined) {
  return String(value ?? '')
    .replace(/\D/g, '')
    .padStart(11, '0')
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private oracle: OracleService,
    private authService: AuthService,
    private loginAttempts: LoginAttemptsService,
  ) {}

  /**
   * Self-service sign-up is only allowed for someone who already exists in MV
   * as an active provider: the code has to exist and its CPF has to be the one
   * being registered. Without this, anyone could create a portal account.
   */
  private async assertProviderOwnsCpf(providerCode: string, cpf: string) {
    const results = await this.oracle.query<ProviderMv[]>(
      `
        SELECT
          cd_prestador "id",
          nr_cpf_cgc "cpf",
          nm_prestador "name"
        FROM dbamv.prestador
        WHERE prestador.cd_prestador = :providerCode
        AND prestador.tp_situacao = 'A'
      `,
      { providerCode: Number(providerCode) },
    )

    const provider = results?.[0]

    if (!provider) {
      throw new BadRequestException(
        'Código de prestador não encontrado na base do MV ou inativo',
      )
    }

    const providerCpf = normalizeCpf(provider.cpf)

    if (providerCpf === '00000000000') {
      throw new BadRequestException(
        'O prestador informado não possui CPF cadastrado no MV. Procure o setor responsável.',
      )
    }

    if (providerCpf !== normalizeCpf(cpf)) {
      throw new BadRequestException(
        'O CPF informado não corresponde ao código de prestador',
      )
    }
  }

  async create({ name, cpf, email, password, providerCode }: CreateUserDto) {
    await this.assertProviderOwnsCpf(providerCode, cpf);

    const emailAlreadyExists = await this.prisma.user.findUnique({
      where: {
        email,
      },
    });

    if (emailAlreadyExists)
      throw new ConflictException('Este e-mail já está em uso');

    const cpfExists = await this.prisma.user.findUnique({
      where: {
        cpf,
      },
    });

    if (cpfExists) throw new ConflictException('Este CPF já está em uso');

    const passwordHash = await hash(password, 8);

    await this.prisma.user.create({
      data: {
        name,
        cpf,
        email,
        password: passwordHash,
      },
    });
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: {
        id,
      },
    });

    if (!user) throw new NotFoundException('Usuário não encontrado');

    const { password, ...rest } = user;

    return rest;
  }

  async changePassword(id: string, currentPassword: string, newPassword: string) {
    const attemptsKey = `pwd:${id}`;

    this.loginAttempts.assertNotBlocked(attemptsKey);

    const user = await this.prisma.user.findUnique({ where: { id } });

    if (!user) throw new NotFoundException('Usuário não encontrado');

    const matches = user.password
      ? await compare(currentPassword, user.password)
      : false;

    if (!matches) {
      this.loginAttempts.registerFailure(attemptsKey, LOGIN_LIMIT);
      throw new BadRequestException('Senha atual incorreta');
    }

    this.loginAttempts.reset(attemptsKey);

    const now = new Date();

    await this.prisma.user.update({
      where: { id },
      data: {
        password: await hash(newPassword, 8),
        update_at: now,
        password_changed_at: now,
      },
    });

    // The old tokens stop working; the current session continues with this one.
    return {
      message: 'Senha atualizada com sucesso',
      access_token: this.authService.signToken(user),
    };
  }

  async update(id: string, { name, email, cpf }: UpdateUserDto) {
    const user = await this.prisma.user.findUnique({
      where: {
        id,
      },
    });

    if (!user) throw new NotFoundException('Usuário não encontrado');

    await this.prisma.user.update({
      data: {
        name,
        email,
        cpf,
      },
      where: {
        id,
      },
    });
  }
}
