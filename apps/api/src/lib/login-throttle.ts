/**
 * Limite de falhas de login por conta e origem (e-mail + IP), complementar ao limite por IP.
 * Só falhas contam, e um login certo zera a contagem: assim ninguém consegue bloquear a conta
 * de outra pessoa errando a senha de propósito a partir de outro endereço.
 * Janela deslizante em memória; numa implantação com várias réplicas, mover para o Postgres.
 */
export class LoginThrottle {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly maxFailures: number,
    private readonly windowMs = 60_000,
  ) {}

  private recent(key: string, now: number): number[] {
    return (this.failures.get(key) ?? []).filter((t) => now - t < this.windowMs);
  }

  /** Verdadeiro quando a chave já atingiu o máximo de falhas na janela. */
  isBlocked(key: string, now = Date.now()): boolean {
    return this.recent(key, now).length >= this.maxFailures;
  }

  recordFailure(key: string, now = Date.now()): void {
    const recent = this.recent(key, now);
    recent.push(now);
    this.failures.set(key, recent);
    if (this.failures.size > 10_000) this.prune(now);
  }

  reset(key: string): void {
    this.failures.delete(key);
  }

  private prune(now: number): void {
    for (const [key, times] of this.failures) {
      if (times.every((t) => now - t >= this.windowMs)) this.failures.delete(key);
    }
  }
}
