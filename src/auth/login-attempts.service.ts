import { HttpException, HttpStatus, Injectable } from '@nestjs/common'

interface AttemptEntry {
  count: number
  firstAt: number
  blockedUntil: number
}

export interface AttemptLimit {
  max: number
  windowMs: number
  blockMs: number
}

export const LOGIN_LIMIT: AttemptLimit = {
  max: 5,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
}

export const IP_LIMIT: AttemptLimit = {
  max: 50,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
}

export const RESET_LIMIT: AttemptLimit = {
  max: 3,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
}

/**
 * Failed-attempt counter kept in memory (per process). Temporary block only,
 * never permanent. The 429 status is deliberate: the web client signs the user
 * out on 401, which would turn a block into a logout.
 */
@Injectable()
export class LoginAttemptsService {
  private readonly entries = new Map<string, AttemptEntry>()

  assertNotBlocked(key: string) {
    const now = Date.now()

    this.cleanup(now)

    const entry = this.entries.get(key)

    if (entry && entry.blockedUntil > now) {
      throw new HttpException(
        'Muitas tentativas. Tente novamente em alguns minutos.',
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
  }

  registerFailure(key: string, { max, windowMs, blockMs }: AttemptLimit) {
    const now = Date.now()
    const current = this.entries.get(key)

    const entry =
      current && now - current.firstAt < windowMs
        ? current
        : { count: 0, firstAt: now, blockedUntil: 0 }

    entry.count += 1

    if (entry.count >= max) {
      entry.blockedUntil = now + blockMs
    }

    this.entries.set(key, entry)
  }

  reset(key: string) {
    this.entries.delete(key)
  }

  /** Drops expired entries so the map does not grow without bound. */
  private cleanup(now: number) {
    this.entries.forEach((entry, key) => {
      const windowEnded = now - entry.firstAt >= 60 * 60 * 1000
      const blockEnded = entry.blockedUntil <= now

      if (windowEnded && blockEnded) this.entries.delete(key)
    })
  }
}
