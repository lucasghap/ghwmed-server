export type TelemedicineMode = 'off' | 'test' | 'live';

export const TELEMEDICINE_MODES: TelemedicineMode[] = ['off', 'test', 'live'];

const MAX_TEST_CPFS = 50;

export function normalizeCpf(value: string | null | undefined) {
  return (value ?? '').replace(/\D/g, '');
}

export function isValidCpf(value: string | null | undefined) {
  const cpf = normalizeCpf(value);

  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  const digit = (length: number) => {
    let sum = 0;

    for (let i = 0; i < length; i++) {
      sum += Number(cpf[i]) * (length + 1 - i);
    }

    const rest = (sum * 10) % 11;

    return rest === 10 ? 0 : rest;
  };

  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

// Texto livre do admin ("CPFs de médicos de teste"): vírgula, ponto e vírgula ou quebra de linha
export function parseCpfInput(value: string | null | undefined) {
  const parts = (value ?? '')
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const cpfs = [...new Set(parts.map(normalizeCpf))];

  return {
    cpfs,
    invalid: parts.filter((part) => !isValidCpf(part)),
    tooMany: cpfs.length > MAX_TEST_CPFS,
  };
}

// Integration.config: { mode, test_cpfs: string[] }. Sem modo gravado a teleconsulta fica desligada.
export function readModeConfig(config: unknown): {
  mode: TelemedicineMode;
  testCpfs: string[];
} {
  const raw = (config ?? {}) as { mode?: unknown; test_cpfs?: unknown };
  const mode = TELEMEDICINE_MODES.includes(raw.mode as TelemedicineMode)
    ? (raw.mode as TelemedicineMode)
    : 'off';
  const testCpfs = Array.isArray(raw.test_cpfs)
    ? raw.test_cpfs.map((cpf) => normalizeCpf(String(cpf))).filter(Boolean)
    : [];

  return { mode, testCpfs };
}

export { MAX_TEST_CPFS };
