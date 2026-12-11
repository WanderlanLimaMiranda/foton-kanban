import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (message = 'Recurso não encontrado') =>
  new AppError(404, 'not_found', message);
export const forbidden = (message = 'Você não tem permissão para esta ação') =>
  new AppError(403, 'forbidden', message);
export const unauthorized = (message = 'Autenticação necessária') =>
  new AppError(401, 'unauthorized', message);
export const unprocessable = (code: string, message: string, details?: unknown) =>
  new AppError(422, code, message, details);
export const conflict = (code: string, message: string, details?: unknown) =>
  new AppError(409, code, message, details);

/** Mensagens legíveis para as restrições do banco que o usuário pode violar. */
const CONSTRAINT_MESSAGES: Record<string, { status: number; code: string; message: string }> = {
  users_email_key: { status: 409, code: 'email_taken', message: 'Este e-mail já está cadastrado' },
  organizations_slug_key: {
    status: 409,
    code: 'slug_taken',
    message: 'Já existe uma organização com este identificador',
  },
  projects_organization_id_key_key: {
    status: 409,
    code: 'project_key_taken',
    message: 'Já existe um projeto com esta chave na organização',
  },
  memberships_pkey: {
    status: 409,
    code: 'already_member',
    message: 'A pessoa já é componente da organização',
  },
  project_members_pkey: {
    status: 409,
    code: 'already_member',
    message: 'A pessoa já faz parte do projeto',
  },
  project_members_organization_id_user_id_fkey: {
    status: 422,
    code: 'not_org_member',
    message: 'Só componentes da organização podem entrar no projeto',
  },
  work_items_project_id_assignee_id_fkey: {
    status: 422,
    code: 'assignee_not_member',
    message: 'O responsável precisa ser membro do projeto',
  },
  work_items_column_id_board_id_fkey: {
    status: 422,
    code: 'invalid_column',
    message: 'A coluna não pertence ao quadro do item',
  },
  work_items_swimlane_id_board_id_fkey: {
    status: 422,
    code: 'invalid_swimlane',
    message: 'A raia não pertence ao quadro do item',
  },
  work_item_links_source_id_target_id_type_key: {
    status: 409,
    code: 'link_exists',
    message: 'Esse vínculo já existe',
  },
  work_item_links_one_parent_idx: {
    status: 409,
    code: 'already_has_parent',
    message: 'O item já tem um pai. Remova o vínculo atual antes de definir outro.',
  },
  work_item_links_parent_cycle: {
    status: 422,
    code: 'parent_cycle',
    message: 'Esse vínculo de pai formaria um ciclo',
  },
  board_columns_check: {
    status: 422,
    code: 'wip_hard_requires_limit',
    message: 'O bloqueio rígido exige um limite de WIP',
  },
  boards_commitment_column_fk: {
    status: 422,
    code: 'flow_point_column',
    message: 'A coluna é o ponto de compromisso do quadro',
  },
  boards_delivery_column_fk: {
    status: 422,
    code: 'flow_point_column',
    message: 'A coluna é o ponto de entrega do quadro',
  },
  work_items_column_done_requires_split: {
    status: 422,
    code: 'column_not_split',
    message: 'A subárea "feito" só existe em coluna dividida',
  },
};

interface PgError {
  code?: string;
  constraint?: string;
}

function isPgError(err: unknown): err is PgError & Error {
  return (
    err instanceof Error &&
    typeof (err as PgError).code === 'string' &&
    (err as PgError).code!.length === 5
  );
}

function send(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return reply
    .status(status)
    .send({ error: { code, message, ...(details === undefined ? {} : { details }) } });
}

export function errorHandler(
  err: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (err instanceof AppError) return send(reply, err.status, err.code, err.message, err.details);

  if (err instanceof ZodError) {
    return send(reply, 400, 'validation_error', 'Dados inválidos', err.flatten());
  }

  if (isPgError(err)) {
    const known = err.constraint ? CONSTRAINT_MESSAGES[err.constraint] : undefined;
    if (known) return send(reply, known.status, known.code, known.message);
    if (err.code === '23505') return send(reply, 409, 'conflict', 'Registro duplicado');
    if (err.code === '23503' || err.code === '23514') {
      return send(reply, 422, 'integrity_violation', 'A operação viola uma regra de integridade', {
        constraint: err.constraint,
      });
    }
  }

  const statusCode = (err as FastifyError).statusCode;
  if (statusCode === 429) {
    return send(
      reply,
      429,
      'rate_limited',
      'Muitas tentativas. Aguarde um minuto e tente novamente.',
    );
  }
  if (statusCode && statusCode >= 400 && statusCode < 500) {
    return send(reply, statusCode, (err as FastifyError).code ?? 'bad_request', err.message);
  }

  request.log.error({ err }, 'erro não tratado');
  return send(reply, 500, 'internal_error', 'Erro interno. Tente novamente em instantes.');
}
