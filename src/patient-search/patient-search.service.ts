import { BadRequestException, Injectable } from '@nestjs/common';
import { OracleService } from 'src/oracle/oracle.service';
import { PrismaService } from 'src/prima.service';
import {
  FindBedsDto,
  FindPatientAttendancesDto,
  SearchOptionsDto,
  SearchPatientsDto,
} from './dto/patient-search.dto';

const PAGE_SIZE = 20;
const OPTIONS_PAGE_SIZE = 30;
const MIN_NAME_LENGTH = 3;
const MAX_SEARCH_TERMS = 5;

const ACCENTED = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ';
const UNACCENTED = 'AAAAAEEEEIIIIOOOOOUUUUC';

const NO_FILTER_MESSAGE =
  'Informe pelo menos um filtro de busca: nome, CPF, código do paciente, ' +
  'CNS ou número do atendimento.';

const NEEDS_PRIMARY_FILTER_MESSAGE =
  'Data de nascimento, nome da mãe e sexo refinam a busca, mas não bastam ' +
  'sozinhos. Informe também o nome, o CPF, o código do paciente, o CNS, o ' +
  'número do atendimento ou um filtro de atendimento com período.';

const NEEDS_PERIOD_MESSAGE =
  'Para buscar só por filtros de atendimento (unidade, setor, convênio, ' +
  'especialidade, profissional ou empresa), informe também o período.';

const INVALID_PERIOD_MESSAGE = 'A data inicial não pode ser maior que a final.';

/**
 * Nomes no MV são gravados em caixa alta e praticamente sem acento, então o
 * termo é normalizado para comparar direto com a coluna — o que mantém o
 * índice de nome utilizável, ao contrário de `UPPER(nm_paciente)`.
 */
function toNameTerms(search?: string) {
  return (search ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_SEARCH_TERMS)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`);
}

/** Termos para colunas que podem ter acento (nome da mãe, descrições). */
function toAccentSafeTerms(search?: string) {
  return toNameTerms(search);
}

/** Lista de inteiros já validada pelo zod — segura para ir literal no SQL. */
function toIdList(ids: number[]) {
  return ids.join(', ');
}

/** Lista de códigos de uma enum fechada — segura para ir literal no SQL. */
function toCodeList(codes: readonly string[]) {
  return codes.map((code) => `'${code}'`).join(', ');
}

export interface PaginatedResult<T> {
  data: T[];
  nextPage: number | null;
}

interface AttendanceFilters {
  attendanceId?: number;
  attendanceTypes: string[];
  status: 'all' | 'admitted' | 'discharged';
  from?: string;
  to?: string;
  companyIds: number[];
  unitIds: number[];
  sectorIds: number[];
  originIds: number[];
  covenantIds: number[];
  specialtyIds: number[];
  providerId?: number;
  bedId?: number;
  onlyMine: boolean;
  /** Resolvido no servidor a partir do usuário autenticado. */
  doctorCpf?: string;
}

@Injectable()
export class PatientSearchService {
  constructor(
    private readonly oracle: OracleService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Busca livre de pacientes. Diferente de `/attendances`, não se limita aos
   * pacientes internados do médico: alcança qualquer paciente do MV, inclusive
   * os que já receberam alta.
   *
   * A paginação nunca devolve total de registros: contar o resultado exige
   * varrer `atendime` inteira (5 milhões de linhas) e levava mais de 20s nos
   * testes. A página seguinte é descoberta buscando uma linha a mais.
   */
  async searchPatients(userId: string, query: SearchPatientsDto) {
    const { page } = query;

    this.assertUsablePeriod(query.from, query.to);

    const params: Record<string, unknown> = {};
    const where: string[] = [];

    const nameTerms = toNameTerms(query.name);

    if (query.name && query.name.trim().length < MIN_NAME_LENGTH) {
      throw new BadRequestException(
        `Informe ao menos ${MIN_NAME_LENGTH} caracteres no nome do paciente.`,
      );
    }

    // Quando o nome conduz a busca, o índice de nome é percorrido em ordem
    // alfabética: o Oracle filtra pela própria chave, para na vigésima primeira
    // linha (`WINDOW NOSORT STOPKEY`) e nunca ordena o resultado inteiro.
    // Um nome comum como "maria" casa ~36 mil pacientes: ordenar tudo levava
    // de 6 a 12 segundos, enquanto a varredura ordenada responde em ~100ms.
    let nameDrivesTheScan = false;

    if (nameTerms.length > 0) {
      // O nome social é raríssimo na base (dezenas em centenas de milhares),
      // mas é o nome certo de quem o tem. Resolvê-lo antes, num percurso do
      // índice próprio, mantém a consulta principal no caminho rápido: só
      // quando há acerto por nome social a cláusula vira um OR.
      const socialIds = await this.findSocialNameMatches(nameTerms);

      const officialName = nameTerms
        .map((_, index) => `p.nm_paciente LIKE :name${index} ESCAPE '\\'`)
        .join('\n              AND ');

      where.push(
        socialIds.length > 0
          ? `((${officialName})
              OR p.cd_paciente IN (${toIdList(socialIds)}))`
          : `(${officialName})`,
      );

      // CPF, CNS e código do paciente são mais seletivos que o nome: havendo
      // um deles, deixamos o otimizador partir dali em vez de percorrer o
      // índice de nome inteiro.
      nameDrivesTheScan =
        socialIds.length === 0 && !query.cpf && !query.cns && !query.patientId;

      nameTerms.forEach((term, index) => {
        params[`name${index}`] = term;
      });
    }

    if (query.cpf) {
      where.push('p.nr_cpf = :cpf');
      params.cpf = query.cpf;
    }

    if (query.cns) {
      where.push('(p.nr_cns = :cns OR p.cd_cns = :cns)');
      params.cns = query.cns;
    }

    if (query.patientId) {
      where.push('p.cd_paciente = :patientId');
      params.patientId = query.patientId;
    }

    if (query.birthDate) {
      // `dt_nascimento` é DATE e pode carregar hora: a comparação é por dia.
      where.push(
        `p.dt_nascimento >= To_Date(:birthDate, 'yyyy-mm-dd')
          AND p.dt_nascimento < To_Date(:birthDate, 'yyyy-mm-dd') + 1`,
      );
      params.birthDate = query.birthDate;
    }

    const motherTerms = toAccentSafeTerms(query.motherName);

    motherTerms.forEach((term, index) => {
      where.push(
        `TRANSLATE(UPPER(p.nm_mae), '${ACCENTED}', '${UNACCENTED}')
          LIKE :mother${index} ESCAPE '\\'`,
      );
      params[`mother${index}`] = term;
    });

    if (query.sex) {
      where.push('p.tp_sexo = :sex');
      params.sex = query.sex;
    }

    const hasPatientFilter =
      nameTerms.length > 0 ||
      Boolean(query.cpf) ||
      Boolean(query.cns) ||
      Boolean(query.patientId);

    const attendanceFilters = await this.resolveAttendanceFilters(
      userId,
      query,
    );

    const hasAttendanceFilter = this.hasAttendanceFilter(attendanceFilters);

    if (!hasPatientFilter && !hasAttendanceFilter) {
      throw new BadRequestException(
        motherTerms.length > 0 || query.birthDate || query.sex
          ? NEEDS_PRIMARY_FILTER_MESSAGE
          : NO_FILTER_MESSAGE,
      );
    }

    if (hasAttendanceFilter) {
      const attendanceWhere = this.buildAttendanceWhere(
        attendanceFilters,
        params,
      );

      if (!hasPatientFilter) {
        this.assertBoundedAttendanceSearch(attendanceFilters);
      }

      // Com um filtro de paciente o otimizador parte do paciente e sonda os
      // atendimentos; sem ele, o caminho barato é o inverso. Em ambos os
      // casos os índices candidatos são listados: deixado à vontade, o
      // otimizador escolhia varrer `atendime` inteira (5,3 milhões de linhas)
      // e a busca por unidade levava 24s em vez de 150ms.
      // `NO_UNNEST` não é enfeite: com bind variables o otimizador estima que
      // `LIKE :nome` casa ~5% de 722 mil pacientes, transforma o EXISTS em
      // join e varre `atendime` inteira — a mesma busca passava de 2 minutos.
      // Mantido como filtro por linha, sonda um dos índices de paciente e
      // responde em poucos segundos. Os três índices são oferecidos juntos
      // porque dois deles cobrem tipo/alta e empresa/especialidade sem tocar
      // a tabela, que é larga: só com o FK a mesma busca passava de 45s.
      where.push(
        hasPatientFilter
          ? `EXISTS (
          SELECT /*+ NO_UNNEST
                     INDEX(a ATENDIME_PACIENTE_FK_I
                             IND_ATENDIME_4_IX
                             IND_ATENDIME_5_IX) */ 1
            FROM dbamv.atendime a
           WHERE a.cd_paciente = p.cd_paciente
            ${attendanceWhere}
        )`
          : `p.cd_paciente IN (
          SELECT /*+ INDEX(a ATENDIME_V_INTERNADOS
                             IND_ATENDIME_2_IX
                             ATENDIME_LEITO_FK_I
                             ATENDIME_CONVENIO_FK_I
                             ATENDIME_ESPECIALID_FK_I
                             ATENDIME_ORI_ATE_FK_I
                             ATENDIME_PRESTADOR_FK_I
                             ATENDIME_PK) */ a.cd_paciente
            FROM dbamv.atendime a
           WHERE 1 = 1
            ${attendanceWhere}
        )`,
      );
    }

    const patients = await this.oracle.query(
      `
      SELECT ${
        nameDrivesTheScan ? '/*+ INDEX(p PACIENTE_NM_PACIENTE_IX) */' : ''
      }
        p.cd_paciente "id"
      ,p.nm_paciente "name"
      ,p.nm_social_paciente "socialName"
      ,p.nr_cpf "cpf"
      ,Nvl(p.nr_cns, p.cd_cns) "cns"
      ,To_Char(p.dt_nascimento, 'dd/mm/yyyy') "birthDate"
      ,fn_idade(p.dt_nascimento, 'a A m M d D') "age"
      ,p.nm_mae "motherName"
      ,p.tp_sexo "sex"
        FROM dbamv.paciente p
       WHERE ${where.join('\n         AND ')}
       ORDER BY ${
         // Sem `cd_paciente` no caminho rápido: qualquer critério extra tira o
         // plano do NOSORT. Homônimos exatos saem na ordem física do índice,
         // que é estável porque o plano está fixado pela dica.
         nameDrivesTheScan ? 'p.nm_paciente' : 'p.nm_paciente, p.cd_paciente'
       }
      OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY
    `,
      {
        ...params,
        offset: (page - 1) * PAGE_SIZE,
        limit: PAGE_SIZE + 1,
      },
    );

    return this.toPage(patients, page, PAGE_SIZE);
  }

  /**
   * Pacientes cujo nome social casa com os termos. A lista é pequena por
   * natureza; o teto existe só para que um termo curto demais não traga a base
   * inteira para dentro de um `IN`.
   */
  private async findSocialNameMatches(terms: string[]) {
    const rows: { id: number }[] = await this.oracle.query(
      `
      SELECT /*+ INDEX_FFS(p IND_PACIENTE_NM_SOCIAL_IX) */ p.cd_paciente "id"
        FROM dbamv.paciente p
       WHERE p.nm_social_paciente IS NOT NULL
        ${terms
          .map(
            (_, index) =>
              `AND p.nm_social_paciente LIKE :social${index} ESCAPE '\\'`,
          )
          .join('\n        ')}
       FETCH FIRST 500 ROWS ONLY
    `,
      Object.fromEntries(terms.map((term, index) => [`social${index}`, term])),
    );

    return rows.map((row) => row.id);
  }

  /** Ficha do paciente, para o cabeçalho da tela de atendimentos. */
  async findPatient(patientId: number) {
    const [patient] = await this.oracle.query(
      `
      SELECT
        p.cd_paciente "id"
      ,p.nm_paciente "name"
      ,p.nm_social_paciente "socialName"
      ,p.nr_cpf "cpf"
      ,Nvl(p.nr_cns, p.cd_cns) "cns"
      ,To_Char(p.dt_nascimento, 'dd/mm/yyyy') "birthDate"
      ,fn_idade(p.dt_nascimento, 'a A m M d D') "age"
      ,p.nm_mae "motherName"
      ,p.tp_sexo "sex"
      ,(SELECT COUNT(*)
          FROM dbamv.atendime a
         WHERE a.cd_paciente = p.cd_paciente) "attendancesCount"
      ,(SELECT COUNT(*)
          FROM dbamv.atendime a
         WHERE a.cd_paciente = p.cd_paciente
           AND a.tp_atendimento = 'I'
           AND a.dt_alta IS NULL) "admittedCount"
        FROM dbamv.paciente p
       WHERE p.cd_paciente = :patientId
    `,
      { patientId },
    );

    if (!patient) {
      throw new BadRequestException('Paciente não encontrado.');
    }

    return patient;
  }

  /**
   * Atendimentos do paciente, do mais recente para o mais antigo. Pacientes
   * oncológicos chegam a centenas de atendimentos, por isso a lista é paginada
   * e aceita os mesmos filtros da busca.
   */
  async findPatientAttendances(
    userId: string,
    patientId: number,
    query: FindPatientAttendancesDto,
  ) {
    const { page } = query;

    this.assertUsablePeriod(query.from, query.to);

    const params: Record<string, unknown> = { patientId };

    const filters = await this.resolveAttendanceFilters(userId, query);
    const attendanceWhere = this.buildAttendanceWhere(filters, params);

    const attendances = await this.oracle.query(
      `
      SELECT
        a.cd_atendimento "id"
      ,a.tp_atendimento "type"
      ,To_Char(a.dt_atendimento, 'dd/mm/yyyy') "date"
      ,To_Char(a.hr_atendimento, 'hh24:mi') "time"
      ,To_Char(a.dt_alta, 'dd/mm/yyyy') "dischargeDate"
      ,CASE
         WHEN a.tp_atendimento = 'I' AND a.dt_alta IS NULL
         THEN Trunc(SYSDATE - a.dt_atendimento)
       END "hospitalizedDays"
      ,c.nm_convenio "covenantName"
      ,e.ds_especialid "specialtyName"
      ,r.nm_prestador "providerName"
      ,o.ds_ori_ate "originName"
      ,s.nm_setor "sectorName"
      ,u.ds_unid_int "unitName"
      ,l.ds_leito "bedName"
      ,m.ds_multi_empresa "companyName"
      ,Nvl(x.ds_pro_fat, ps.ds_procedimento) "procedureName"
        FROM dbamv.atendime a
             LEFT JOIN dbamv.convenio c ON c.cd_convenio = a.cd_convenio
             LEFT JOIN dbamv.especialid e ON e.cd_especialid = a.cd_especialid
             LEFT JOIN dbamv.prestador r ON r.cd_prestador = a.cd_prestador
             LEFT JOIN dbamv.ori_ate o ON o.cd_ori_ate = a.cd_ori_ate
             LEFT JOIN dbamv.setor s ON s.cd_setor = o.cd_setor
             LEFT JOIN dbamv.leito l ON l.cd_leito = a.cd_leito
             LEFT JOIN dbamv.unid_int u ON u.cd_unid_int = l.cd_unid_int
             LEFT JOIN dbamv.multi_empresas m
               ON m.cd_multi_empresa = a.cd_multi_empresa
             LEFT JOIN dbamv.pro_fat x ON x.cd_pro_fat = a.cd_pro_int
             LEFT JOIN dbamv.procedimento_sus ps
               ON ps.cd_procedimento = a.cd_procedimento
       WHERE a.cd_paciente = :patientId
        ${attendanceWhere}
       ORDER BY a.dt_atendimento DESC, a.cd_atendimento DESC
      OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY
    `,
      {
        ...params,
        offset: (page - 1) * PAGE_SIZE,
        limit: PAGE_SIZE + 1,
      },
    );

    return this.toPage(attendances, page, PAGE_SIZE);
  }

  /**
   * Listas curtas o bastante para carregar inteiras e filtrar no próprio
   * combo: empresas, unidades, setores, origens, convênios e especialidades.
   * As grandes (profissionais, leitos) têm endpoint paginado próprio.
   */
  async findFilterOptions() {
    const [companies, units, sectors, origins, covenants, specialties] =
      await Promise.all([
        this.oracle.query(`
          SELECT cd_multi_empresa "id", ds_multi_empresa "label"
            FROM dbamv.multi_empresas
           ORDER BY ds_multi_empresa
        `),
        this.oracle.query(`
          SELECT cd_unid_int "id", ds_unid_int "label", sn_ativo "active"
            FROM dbamv.unid_int
           ORDER BY Decode(sn_ativo, 'S', 0, 1), ds_unid_int
        `),
        // Só os setores que de fato aparecem na origem de um atendimento: a
        // tabela tem 679 linhas, a maioria sem relação com atendimento.
        this.oracle.query(`
          SELECT s.cd_setor "id", s.nm_setor "label"
            FROM dbamv.setor s
           WHERE EXISTS (SELECT 1
                           FROM dbamv.ori_ate o
                          WHERE o.cd_setor = s.cd_setor)
           ORDER BY s.nm_setor
        `),
        this.oracle.query(`
          SELECT cd_ori_ate "id", ds_ori_ate "label", sn_ativo "active"
            FROM dbamv.ori_ate
           ORDER BY Decode(sn_ativo, 'S', 0, 1), ds_ori_ate
        `),
        this.oracle.query(`
          SELECT cd_convenio "id", nm_convenio "label", sn_ativo "active"
            FROM dbamv.convenio
           ORDER BY Decode(sn_ativo, 'S', 0, 1), nm_convenio
        `),
        this.oracle.query(`
          SELECT cd_especialid "id", ds_especialid "label", sn_ativo "active"
            FROM dbamv.especialid
           ORDER BY Decode(sn_ativo, 'S', 0, 1), ds_especialid
        `),
      ]);

    return { companies, units, sectors, origins, covenants, specialties };
  }

  /** Profissionais: 29 mil cadastros, então só por busca e paginado. */
  async findProviders({ search, page }: SearchOptionsDto) {
    const terms = toNameTerms(search);

    // `prestador` guarda a foto do profissional, então varrer a tabela é caro:
    // com termo, o índice de nome resolve o filtro e só as linhas da página
    // chegam à tabela; sem termo, o mesmo índice já entrega a ordem alfabética.
    const filter =
      terms.length > 0
        ? `AND r.rowid IN (
            SELECT /*+ INDEX_FFS(x IND_PRESTADOR_21_IX) */ x.rowid
              FROM dbamv.prestador x
             WHERE 1 = 1
              ${terms
                .map(
                  (_, index) =>
                    `AND x.nm_prestador LIKE :term${index} ESCAPE '\\'`,
                )
                .join('\n              ')}
          )`
        : '';

    const providers = await this.oracle.query(
      `
      SELECT /*+ INDEX(r IND_PRESTADOR_21_IX) */
        r.cd_prestador "id"
      ,r.nm_prestador "label"
      ,r.ds_codigo_conselho "councilCode"
      ,r.tp_situacao "status"
        FROM dbamv.prestador r
       WHERE r.nm_prestador IS NOT NULL
        ${filter}
       ORDER BY r.nm_prestador, r.cd_prestador
      OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY
    `,
      {
        ...Object.fromEntries(
          terms.map((term, index) => [`term${index}`, term]),
        ),
        offset: (page - 1) * OPTIONS_PAGE_SIZE,
        limit: OPTIONS_PAGE_SIZE + 1,
      },
    );

    return this.toPage(providers, page, OPTIONS_PAGE_SIZE);
  }

  /** Leitos: 1.635 no total, filtráveis pela unidade já escolhida. */
  async findBeds({ search, unitIds, page }: FindBedsDto) {
    const terms = toNameTerms(search);

    const filter = terms
      .map((_, index) => `AND l.ds_leito LIKE :term${index} ESCAPE '\\'`)
      .join('\n        ');

    const unitFilter =
      unitIds.length > 0 ? `AND l.cd_unid_int IN (${toIdList(unitIds)})` : '';

    const beds = await this.oracle.query(
      `
      SELECT
        l.cd_leito "id"
      ,l.ds_leito "label"
      ,u.ds_unid_int "unitName"
        FROM dbamv.leito l
             LEFT JOIN dbamv.unid_int u ON u.cd_unid_int = l.cd_unid_int
       WHERE 1 = 1
        ${unitFilter}
        ${filter}
       ORDER BY u.ds_unid_int, l.ds_leito, l.cd_leito
      OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY
    `,
      {
        ...Object.fromEntries(
          terms.map((term, index) => [`term${index}`, term]),
        ),
        offset: (page - 1) * OPTIONS_PAGE_SIZE,
        limit: OPTIONS_PAGE_SIZE + 1,
      },
    );

    return this.toPage(beds, page, OPTIONS_PAGE_SIZE);
  }

  /**
   * `onlyMine` é resolvido aqui: o CPF do médico vem do cadastro autenticado,
   * nunca do cliente, como no resto do produto.
   */
  private async resolveAttendanceFilters(
    userId: string,
    query: FindPatientAttendancesDto | SearchPatientsDto,
  ): Promise<AttendanceFilters> {
    const filters: AttendanceFilters = {
      attendanceId: (query as SearchPatientsDto).attendanceId,
      attendanceTypes: query.attendanceTypes,
      status: query.status,
      from: query.from,
      to: query.to,
      companyIds: query.companyIds,
      unitIds: query.unitIds,
      sectorIds: query.sectorIds,
      originIds: query.originIds,
      covenantIds: query.covenantIds,
      specialtyIds: query.specialtyIds,
      providerId: query.providerId,
      bedId: query.bedId,
      onlyMine: query.onlyMine,
    };

    if (!filters.onlyMine) {
      return filters;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { cpf: true },
    });

    const cpf = (user?.cpf ?? '').replace(/\D/g, '');

    if (!cpf) {
      throw new BadRequestException(
        'Seu cadastro está sem CPF, então não é possível filtrar apenas os ' +
          'seus atendimentos.',
      );
    }

    return { ...filters, doctorCpf: cpf };
  }

  private hasAttendanceFilter(filters: AttendanceFilters) {
    return Boolean(
      filters.attendanceId ||
        filters.attendanceTypes.length > 0 ||
        filters.status !== 'all' ||
        filters.from ||
        filters.to ||
        filters.companyIds.length > 0 ||
        filters.unitIds.length > 0 ||
        filters.sectorIds.length > 0 ||
        filters.originIds.length > 0 ||
        filters.covenantIds.length > 0 ||
        filters.specialtyIds.length > 0 ||
        filters.providerId ||
        filters.bedId ||
        filters.onlyMine,
    );
  }

  /**
   * Sem nenhum dado do paciente, um filtro amplo (uma unidade, um convênio)
   * varre anos de histórico. `status=admitted` é a exceção: são ~350 linhas e
   * o índice de internados resolve na hora.
   */
  private assertBoundedAttendanceSearch(filters: AttendanceFilters) {
    const isBounded =
      Boolean(filters.attendanceId) ||
      filters.status === 'admitted' ||
      Boolean(filters.from && filters.to);

    if (!isBounded) {
      throw new BadRequestException(NEEDS_PERIOD_MESSAGE);
    }
  }

  private assertUsablePeriod(from?: string, to?: string) {
    if (from && to && from > to) {
      throw new BadRequestException(INVALID_PERIOD_MESSAGE);
    }
  }

  /** Predicados sobre `dbamv.atendime a`, já com os binds registrados. */
  private buildAttendanceWhere(
    filters: AttendanceFilters,
    params: Record<string, unknown>,
  ) {
    const where: string[] = [];

    if (filters.attendanceId) {
      where.push('AND a.cd_atendimento = :attendanceId');
      params.attendanceId = filters.attendanceId;
    }

    if (filters.attendanceTypes.length > 0) {
      where.push(
        `AND a.tp_atendimento IN (${toCodeList(filters.attendanceTypes)})`,
      );
    }

    if (filters.status === 'admitted') {
      where.push("AND a.tp_atendimento = 'I' AND a.dt_alta IS NULL");
    }

    if (filters.status === 'discharged') {
      where.push('AND a.dt_alta IS NOT NULL');
    }

    if (filters.from) {
      where.push("AND a.dt_atendimento >= To_Date(:dateFrom, 'yyyy-mm-dd')");
      params.dateFrom = filters.from;
    }

    if (filters.to) {
      where.push("AND a.dt_atendimento < To_Date(:dateTo, 'yyyy-mm-dd') + 1");
      params.dateTo = filters.to;
    }

    if (filters.companyIds.length > 0) {
      where.push(`AND a.cd_multi_empresa IN (${toIdList(filters.companyIds)})`);
    }

    if (filters.unitIds.length > 0) {
      where.push(`AND a.cd_leito IN (
          SELECT l.cd_leito
            FROM dbamv.leito l
           WHERE l.cd_unid_int IN (${toIdList(filters.unitIds)})
        )`);
    }

    if (filters.sectorIds.length > 0) {
      where.push(`AND a.cd_ori_ate IN (
          SELECT o.cd_ori_ate
            FROM dbamv.ori_ate o
           WHERE o.cd_setor IN (${toIdList(filters.sectorIds)})
        )`);
    }

    if (filters.originIds.length > 0) {
      where.push(`AND a.cd_ori_ate IN (${toIdList(filters.originIds)})`);
    }

    if (filters.covenantIds.length > 0) {
      where.push(`AND a.cd_convenio IN (${toIdList(filters.covenantIds)})`);
    }

    if (filters.specialtyIds.length > 0) {
      where.push(`AND a.cd_especialid IN (${toIdList(filters.specialtyIds)})`);
    }

    if (filters.providerId) {
      where.push('AND a.cd_prestador = :providerId');
      params.providerId = filters.providerId;
    }

    if (filters.bedId) {
      where.push('AND a.cd_leito = :bedId');
      params.bedId = filters.bedId;
    }

    if (filters.doctorCpf) {
      where.push(`AND a.cd_prestador IN (
          SELECT r.cd_prestador
            FROM dbamv.prestador r
           WHERE r.nr_cpf_cgc = :doctorCpf
        )`);
      params.doctorCpf = filters.doctorCpf;
    }

    return where.join('\n        ');
  }

  /** Uma linha a mais é buscada só para saber se existe próxima página. */
  private toPage<T>(rows: T[], page: number, size: number): PaginatedResult<T> {
    return {
      data: rows.slice(0, size),
      nextPage: rows.length > size ? page + 1 : null,
    };
  }
}
