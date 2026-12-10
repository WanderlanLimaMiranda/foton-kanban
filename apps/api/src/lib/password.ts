import { hash, verify } from '@node-rs/argon2';

// @node-rs/argon2 usa Argon2id por padrão. Parâmetros alinhados à recomendação do OWASP.
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

/** Hash fixo para gastar o mesmo tempo quando o e-mail não existe. */
let dummyHash: Promise<string> | null = null;
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword('senha-inexistente-para-tempo-constante');
  return dummyHash;
}
