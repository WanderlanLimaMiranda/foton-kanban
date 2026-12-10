/**
 * Limites de falha de login por conta, complementares ao limite por IP do @fastify/rate-limit.
 *
 * - Por conta e origem (e-mail + IP): poucas falhas por minuto. Barra tentativas em sequência
 *   de uma mesma origem sem afetar a pessoa legítima, que está em outro IP.
 * - Por conta (só e-mail): teto maior numa janela longa, somando todas as origens. Barra o ataque
 *   distribuído por muitos IPs contra uma mesma conta.
 * - IPs de onde a conta já entrou com sucesso não são barrados pelo teto global, para que um
 *   ataque distribuído não tranque a dona da conta do lado de fora.
 *
 * Só falhas contam; um login certo zera o contador daquela origem. Estado em memória: numa
 * implantação com várias réplicas, mover para o Postgres ou um cache compartilhado.
 */
export class LoginThrottle {
  private readonly pairFailures = new Map<string, number[]>();
  private readonly accountFailures = new Map<string, number[]>();
  private readonly knownIps = new Map<string, Set<string>>();

  constructor(
    private readonly maxPairFailures: number,
    private readonly maxAccountFailures = maxPairFailures * 5,
    private readonly pairWindowMs = 60_000,
    private readonly accountWindowMs = 15 * 60_000,
  ) {}

  private static recent(map: Map<string, number[]>, key: string, windowMs: number, now: number) {
    return (map.get(key) ?? []).filter((t) => now - t < windowMs);
  }

  /** Motivo do bloqueio, ou null quando a tentativa pode seguir. */
  check(email: string, ip: string, now = Date.now()): 'origin' | 'account' | null {
    const pair = LoginThrottle.recent(this.pairFailures, `${email}|${ip}`, this.pairWindowMs, now);
    if (pair.length >= this.maxPairFailures) return 'origin';
    if (this.knownIps.get(email)?.has(ip)) return null;
    const account = LoginThrottle.recent(this.accountFailures, email, this.accountWindowMs, now);
    return account.length >= this.maxAccountFailures ? 'account' : null;
  }

  recordFailure(email: string, ip: string, now = Date.now()): void {
    const pairKey = `${email}|${ip}`;
    this.pairFailures.set(pairKey, [
      ...LoginThrottle.recent(this.pairFailures, pairKey, this.pairWindowMs, now),
      now,
    ]);
    this.accountFailures.set(email, [
      ...LoginThrottle.recent(this.accountFailures, email, this.accountWindowMs, now),
      now,
    ]);
    if (this.pairFailures.size + this.accountFailures.size > 20_000) this.prune(now);
  }

  recordSuccess(email: string, ip: string): void {
    this.pairFailures.delete(`${email}|${ip}`);
    const ips = this.knownIps.get(email) ?? new Set<string>();
    ips.add(ip);
    // Guarda só os IPs mais recentes de cada conta.
    if (ips.size > 20) ips.delete(ips.values().next().value!);
    this.knownIps.set(email, ips);
  }

  private prune(now: number): void {
    for (const [key, times] of this.pairFailures) {
      if (times.every((t) => now - t >= this.pairWindowMs)) this.pairFailures.delete(key);
    }
    for (const [key, times] of this.accountFailures) {
      if (times.every((t) => now - t >= this.accountWindowMs)) this.accountFailures.delete(key);
    }
  }
}
