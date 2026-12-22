/**
 * Variáveis aceitas nas URLs das integrações de exame.
 *
 * Mesma grafia da tela: `<cd_itped_rx>` e companhia.
 */
export type ReportUrlValues = Record<string, string | number | null | undefined>

export function applyReportUrlValues(url: string, values: ReportUrlValues) {
  return Object.entries(values).reduce(
    (result, [key, value]) =>
      result.split(`<${key}>`).join(String(value ?? '')),
    url,
  )
}

/**
 * Base do item para a rota de laudo do Felício Rocho no GHAP Flow.
 *
 * Lá do outro lado o mesmo `cd_itped_rx` pode existir no MV e no MV2000 — a
 * base da patologia foi copiada quando o MVSoul nasceu —, então quem pede diz
 * de onde veio. O gdoctor lê apenas o MVSoul (`dbamv`), de modo que aqui é
 * sempre `mv`; sem o parâmetro o GHAP Flow assume o mesmo, e mandá-lo deixa a
 * escolha explícita em vez de dependente do padrão dele.
 */
export function withFelicioRochoSystem(url: string) {
  if (!url.includes('/laudos/hospital-felicio-rocho/')) return url
  if (/[?&]sistema=/i.test(url)) return url

  return `${url}${url.includes('?') ? '&' : '?'}sistema=mv`
}

/**
 * O GHAP Flow responde `{ mode: 'open_url', url }` quando o laudo não é PDF e
 * sim visualizador web — o caso do setor 116, de anatomia patológica.
 */
export function extractOpenUrl(buffer: Buffer): string | undefined {
  const text = buffer.subarray(0, 4096).toString('utf8').trim()

  if (!text.startsWith('{')) return undefined

  try {
    const parsed = JSON.parse(buffer.toString('utf8')) as {
      mode?: string
      url?: string
    }

    return parsed.mode === 'open_url' && parsed.url?.trim()
      ? parsed.url
      : undefined
  } catch {
    return undefined
  }
}

const BASE64_KEYS = ['BASE64', 'base64', 'pdf', 'data', 'content', 'result']

/** Aceita tanto os bytes do laudo quanto um JSON com ele em base64. */
export function toBase64(buffer: Buffer) {
  const text = buffer.subarray(0, 4096).toString('utf8').trim()

  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(buffer.toString('utf8')) as Record<
        string,
        unknown
      >
      const key = BASE64_KEYS.find(
        (candidate) => typeof parsed[candidate] === 'string',
      )

      if (key) return parsed[key] as string
    } catch {
      // Não era JSON inteiro: segue como bytes.
    }
  }

  return buffer.toString('base64')
}
