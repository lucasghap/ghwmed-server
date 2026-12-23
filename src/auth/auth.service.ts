import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { compare } from 'bcryptjs'
import { OracleService } from 'src/oracle/oracle.service'
import { PrismaService } from 'src/prima.service'
import { IP_LIMIT, LOGIN_LIMIT, LoginAttemptsService } from './login-attempts.service'
import { CreateAuthDto } from './dto/create-auth.dto'
import { PASSWORD_NOT_SET_MESSAGE, USER_ROLES, USER_STATUSES } from './roles'

interface ProviderMv {
  id: number
  cpf: string
  name: string
}

@Injectable()
export class AuthService {
  constructor(
    private oracle: OracleService,
    private prisma: PrismaService,
    private jwtService: JwtService,
    private loginAttempts: LoginAttemptsService,
  ) {}

  signToken(user: { id: string; email: string | null; role: string }) {
    return this.jwtService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    })
  }

  async create({ cpf, email, password, providerId, token }: CreateAuthDto, ip?: string) {
    let providerMv: ProviderMv | null = null

    // The per-IP bucket only makes sense when the proxy chain is configured
    // (TRUST_PROXY), otherwise every request shares the proxy address.
    const ipKey = process.env.TRUST_PROXY && ip ? `ip:${ip}` : null
    const identifier = (cpf ? cpf.replace(/\D/g, '') : email?.trim().toLowerCase()) || null
    const accountKey = !providerId && identifier ? `auth:${identifier}` : null

    if (ipKey) this.loginAttempts.assertNotBlocked(ipKey)
    if (accountKey) this.loginAttempts.assertNotBlocked(accountKey)

    const registerFailure = () => {
      if (ipKey) this.loginAttempts.registerFailure(ipKey, IP_LIMIT)
      if (accountKey) this.loginAttempts.registerFailure(accountKey, LOGIN_LIMIT)
    }

    // Signing in with a provider skips the password, so the PEP token is mandatory.
    if ((providerId || token) && token !== process.env.TOKEN_PEP) {
      registerFailure()
      throw new BadRequestException('Token inválido')
    }

    if (providerId) {
      const results = await this.oracle.query(`
        SELECT
          cd_prestador "id",
          nr_cpf_cgc "cpf",
          nm_prestador "name"
        FROM dbamv.prestador 
        WHERE prestador.cd_prestador = :providerId
        AND prestador.tp_situacao = 'A'
      `, {
        providerId
      })

      providerMv = results[0]

      if (!providerMv) {
        throw new NotFoundException('Prestador não foi encontrado na base do MV ou está inativo')
      }
    }

    const identifierCpf = providerMv?.cpf
      ? providerMv.cpf.padStart(11, '0')
      : cpf || undefined

    let user = identifierCpf
      ? await this.prisma.user.findUnique({
          where: {
            cpf: identifierCpf,
          },
        })
      : email
        ? await this.prisma.user.findUnique({
            where: {
              email,
            },
          })
        : null

    const invalidCredentialsMessage =
      !identifierCpf && email ? 'E-mail ou senha inválidos' : 'CPF ou senha inválidos'

    // First access through the PEP: the account is created from MV data, without
    // e-mail or password. The doctor sets a password on the first CPF login.
    if (!user && providerMv) {
      user = await this.prisma.user.create({
        data: {
          name: providerMv.name,
          cpf: identifierCpf,
        },
      })
    }

    if (!user) {
      registerFailure()
      throw new UnauthorizedException(invalidCredentialsMessage)
    }

    if (user.status === USER_STATUSES.INACTIVE) {
      throw new UnauthorizedException('Usuário inativo')
    }

    if (providerId && user.role === USER_ROLES.ADMIN) {
      throw new UnauthorizedException('CPF ou senha inválidos')
    }

    if (!providerId) {
      if (!password) {
        registerFailure()
        throw new UnauthorizedException(invalidCredentialsMessage)
      }

      if (!user.password) {
        throw new ForbiddenException(PASSWORD_NOT_SET_MESSAGE)
      }

      const passwordMatch = await compare(password, user.password)

      if (!passwordMatch) {
        registerFailure()
        throw new UnauthorizedException(invalidCredentialsMessage)
      }
    }

    if (accountKey) this.loginAttempts.reset(accountKey)

    const accessToken = this.signToken(user)

    return {
      access_token: accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    }
  }
}
