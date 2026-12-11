import { useParams } from 'react-router-dom';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isId = (value: string | null | undefined): value is string =>
  typeof value === 'string' && UUID.test(value);

/**
 * Id vindo da rota, só se for um UUID. Os ids entram em caminhos da API: um valor forjado no
 * link (com "?", "/" ou ".." decodificados) poderia mandar a requisição para outro endpoint.
 */
export function useIdParam(name: string): string {
  const value = useParams()[name];
  return isId(value) ? value : '';
}
