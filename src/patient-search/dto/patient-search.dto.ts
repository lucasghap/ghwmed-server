import { createZodDto } from 'nestjs-zod';
import { z } from 'nestjs-zod/z';

/** Tipos de atendimento do MV (`atendime.tp_atendimento`). */
export const ATTENDANCE_TYPES = ['I', 'A', 'U', 'E', 'S', 'B'] as const;

/** Situação do atendimento, derivada de `dt_alta` / `tp_atendimento`. */
export const ATTENDANCE_STATUSES = ['all', 'admitted', 'discharged'] as const;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD)');

/** Lista de inteiros: aceita `?x=1&x=2` e `?x=1,2`. */
const idList = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) => {
    if (value === undefined) return [];

    const items = Array.isArray(value) ? value : [value];

    return items
      .flatMap((item) => item.split(','))
      .map((item) => item.trim())
      .filter(Boolean)
      .map(Number);
  })
  .pipe(z.array(z.number().int().positive()).max(50));

const codeList = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) => {
    if (value === undefined) return [];

    const items = Array.isArray(value) ? value : [value];

    return items
      .flatMap((item) => item.split(','))
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);
  })
  .pipe(z.array(z.enum(ATTENDANCE_TYPES)).max(ATTENDANCE_TYPES.length));

const positiveInt = z.coerce.number().int().positive().optional();

const page = z.coerce.number().int().positive().max(1000).default(1);

/** Texto opcional: string vazia vira `undefined`, nunca um filtro vazio. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

/** `?onlyMine=true` liga; ausente, vazio, `false` ou `0` desligam. */
const flag = z
  .union([z.string(), z.boolean()])
  .optional()
  .transform((value) => value === true || value === 'true' || value === '1');

/** Só dígitos — o cliente pode mandar com máscara. */
const digits = (max: number) =>
  z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ?? '').replace(/\D/g, '') || undefined)
    .refine(
      (value) => value === undefined || value.length <= max,
      'Valor inválido',
    );

const searchPatientsQuerySchema = z.object({
  // Dados do paciente
  name: text(120),
  cpf: digits(11),
  cns: digits(15),
  patientId: positiveInt,
  birthDate: isoDate.optional(),
  motherName: text(120),
  sex: z.enum(['M', 'F', 'I', 'G']).optional(),

  // Dados do atendimento
  attendanceId: positiveInt,
  attendanceTypes: codeList,
  status: z.enum(ATTENDANCE_STATUSES).default('all'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  companyIds: idList,
  unitIds: idList,
  sectorIds: idList,
  originIds: idList,
  covenantIds: idList,
  specialtyIds: idList,
  providerId: positiveInt,
  bedId: positiveInt,

  /** Restringe aos atendimentos em que o próprio médico é o prestador. */
  onlyMine: flag,

  page,
});

const findAttendancesQuerySchema = z.object({
  attendanceTypes: codeList,
  status: z.enum(ATTENDANCE_STATUSES).default('all'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  companyIds: idList,
  unitIds: idList,
  sectorIds: idList,
  originIds: idList,
  covenantIds: idList,
  specialtyIds: idList,
  providerId: positiveInt,
  bedId: positiveInt,
  onlyMine: flag,
  page,
});

const searchOptionsQuerySchema = z.object({
  search: text(120),
  page,
});

const findBedsQuerySchema = z.object({
  search: text(120),
  unitIds: idList,
  page,
});

export class SearchPatientsDto extends createZodDto(
  searchPatientsQuerySchema,
) {}
export class FindPatientAttendancesDto extends createZodDto(
  findAttendancesQuerySchema,
) {}
export class SearchOptionsDto extends createZodDto(searchOptionsQuerySchema) {}
export class FindBedsDto extends createZodDto(findBedsQuerySchema) {}
