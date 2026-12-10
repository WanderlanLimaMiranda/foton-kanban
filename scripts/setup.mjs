// Cria o .env a partir do .env.example com segredos aleatórios (senha do banco e JWT_SECRET).
// Se o .env já existir, só substitui valores de exemplo que ainda estejam nele; nada mais muda.
// Uso: npm run setup
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const PLACEHOLDER = 'gere-com-npm-run-setup';
const LEGACY_PLACEHOLDERS = ['troque-este-segredo-por-um-valor-aleatorio-longo'];

const example = readFileSync('.env.example', 'utf8');
const jwtSecret = randomBytes(48).toString('base64url');

if (!existsSync('.env')) {
  const dbPassword = randomBytes(18).toString('hex');
  const env = example
    .split('\n')
    .map((line) =>
      line.startsWith('JWT_SECRET=')
        ? `JWT_SECRET=${jwtSecret}`
        : line.replaceAll(PLACEHOLDER, dbPassword),
    )
    .join('\n');
  writeFileSync('.env', env);
  console.log('.env criado com senha do banco e JWT_SECRET aleatórios.');
} else {
  const current = readFileSync('.env', 'utf8');
  let changed = false;
  const env = current
    .split('\n')
    .map((line) => {
      const [name, value] = [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)];
      if (name === 'JWT_SECRET' && (value === PLACEHOLDER || LEGACY_PLACEHOLDERS.includes(value))) {
        changed = true;
        return `JWT_SECRET=${jwtSecret}`;
      }
      return line;
    })
    .join('\n');
  if (env.includes(PLACEHOLDER)) {
    console.warn(
      `Atenção: o .env ainda tem "${PLACEHOLDER}" (senha do banco). Ajuste à mão ou apague o .env e rode de novo.`,
    );
  }
  if (changed) {
    writeFileSync('.env', env);
    console.log('JWT_SECRET de exemplo substituído por um valor aleatório no .env existente.');
  } else {
    console.log('.env já existe e não tem segredos de exemplo; nada a fazer.');
  }
}
