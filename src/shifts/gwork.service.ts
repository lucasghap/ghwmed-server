import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * Cliente HTTP da integração de plantão do Gwork.
 *
 * Todas as rotas são POST (o Gwork não aceita CPF em querystring, para não deixar
 * o dado em log de URL) e são autenticadas pela chave de serviço — quem autentica
 * o médico é o Gdoctor.
 */

const REQUEST_TIMEOUT_MS = 15_000;

const NOT_CONFIGURED_MESSAGE =
  'Integração de plantão não configurada neste ambiente.';

const UNREACHABLE_MESSAGE =
  'Não foi possível falar com o Gwork agora. Tente de novo em instantes.';

/**
 * `@types/node` 16 não declara o `fetch` nativo (disponível no runtime a partir
 * do Node 18). O acesso é feito pelo `globalThis` com um contrato mínimo em vez
 * de uma declaração global, que conflitaria quando os tipos forem atualizados.
 */
interface GworkResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

type FetchFn = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: unknown;
  },
) => Promise<GworkResponse>;

@Injectable()
export class GworkService {
  private readonly logger = new Logger(GworkService.name);

  private get baseUrl() {
    return (process.env.GWORK_API_URL ?? '').trim().replace(/\/+$/, '');
  }

  private get serviceKey() {
    return (process.env.GWORK_SERVICE_KEY ?? '').trim();
  }

  get isConfigured() {
    return Boolean(this.baseUrl && this.serviceKey);
  }

  /**
   * Chama uma rota da integração do Gwork. Erros de negócio do Gwork são
   * repassados com a mensagem e o status originais: elas já estão escritas
   * para o médico ler na tela.
   */
  async post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    if (!this.isConfigured) {
      this.logger.error(
        'GWORK_API_URL e/ou GWORK_SERVICE_KEY não configurados — ponto de plantão indisponível.',
      );

      throw new ServiceUnavailableException(NOT_CONFIGURED_MESSAGE);
    }

    const request = (globalThis as { fetch?: FetchFn }).fetch;

    if (!request) {
      this.logger.error(
        'Runtime sem fetch nativo (Node 18+ necessário) — ponto de plantão indisponível.',
      );

      throw new ServiceUnavailableException(NOT_CONFIGURED_MESSAGE);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: GworkResponse;

    try {
      response = await request(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-gwork-service-key': this.serviceKey,
          'x-gwork-client': 'service',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      // Nunca registramos o corpo: ele carrega o CPF do médico.
      this.logger.error(
        `Falha de rede ao chamar ${path} no Gwork: ${
          error instanceof Error ? error.message : 'erro desconhecido'
        }`,
      );

      throw new ServiceUnavailableException(UNREACHABLE_MESSAGE);
    } finally {
      clearTimeout(timeout);
    }

    const payload = await this.parseBody(response);

    if (!response.ok) {
      const message = this.messageOf(payload) ?? UNREACHABLE_MESSAGE;

      this.logger.warn(
        `Gwork respondeu ${response.status} em ${path}: ${message}`,
      );

      throw new HttpException(
        { statusCode: response.status, message },
        response.status,
      );
    }

    return payload as T;
  }

  private async parseBody(response: GworkResponse): Promise<unknown> {
    try {
      const raw = await response.text();

      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  /** O Nest do Gwork devolve `message` como texto ou como lista de erros de validação. */
  private messageOf(payload: unknown): string | null {
    if (!payload || typeof payload !== 'object') {
      return null;
    }

    const message = (payload as { message?: unknown }).message;

    if (typeof message === 'string' && message.trim()) {
      return message;
    }

    if (Array.isArray(message)) {
      const joined = message.filter((item) => typeof item === 'string').join('. ');

      return joined || null;
    }

    return null;
  }
}
