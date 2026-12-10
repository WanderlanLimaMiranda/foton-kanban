/**
 * Limite de tentativas de login por conta (e-mail), complementar ao limite por IP:
 * trocar de IP não ajuda a adivinhar a senha de uma mesma pessoa.
 * Janela deslizante em memória; numa implantação com várias réplicas, mover para o Postgres.
 */
export class LoginThrottle {
  private readonly attempts = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs = 60_000,
  ) {}

  /** Registra uma tentativa e diz se ela ainda cabe no limite. */
  hit(key: string, now = Date.now()): boolean {
    const recent = (this.attempts.get(key) ?? []).filter((t) => now - t < this.windowMs);
    recent.push(now);
    this.attempts.set(key, recent);
    if (this.attempts.size > 10_000) this.prune(now);
    return recent.length <= this.maxAttempts;
  }

  /** Login bem-sucedido zera as tentativas da conta. */
  reset(key: string): void {
    this.attempts.delete(key);
  }

  private prune(now: number): void {
    for (const [key, times] of this.attempts) {
      if (times.every((t) => now - t >= this.windowMs)) this.attempts.delete(key);
    }
  }
}
