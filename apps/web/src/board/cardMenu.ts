import {
  DEFAULT_CARD_FIELDS,
  type CardColor,
  type CardField,
  type CardRule,
  type WorkItem,
} from '@foton/shared';
import { createContext, useContext } from 'react';

/** Ações extras do menu do cartão; ausentes quando a pessoa só pode ler. */
export interface CardMenuActions {
  onTransfer?: (item: WorkItem) => void;
  /** Só aparece para itens no upstream (antes do ponto de compromisso). */
  onDiscard?: (item: WorkItem) => void;
  canDiscard?: (item: WorkItem) => boolean;
}

export const CardMenuContext = createContext<CardMenuActions>({});

/** Checklist de tarefas dos cartões (história e bug), como no Azure Boards. */
export interface CardTasks {
  byParent: Map<string, WorkItem[]>;
  canEdit: boolean;
  onToggle: (task: WorkItem, closed: boolean) => void;
  onAdd: (parent: WorkItem, title: string) => Promise<void>;
  onOpen: (task: WorkItem) => void;
}

export const CardTasksContext = createContext<CardTasks>({
  byParent: new Map(),
  canEdit: false,
  onToggle: () => {},
  onAdd: async () => {},
  onOpen: () => {},
});
export const useCardTasks = () => useContext(CardTasksContext);
export const useCardMenu = () => useContext(CardMenuContext);

/** Configuração visual do quadro aplicada a cada cartão. */
export interface CardStyle {
  fields: Record<CardField, boolean>;
  rules: CardRule[];
  tagColors: Record<string, CardColor>;
}

export const CardStyleContext = createContext<CardStyle>({
  fields: DEFAULT_CARD_FIELDS,
  rules: [],
  tagColors: {},
});
export const useCardStyle = () => useContext(CardStyleContext);

/** Cor configurada para a tag, sem diferenciar maiúsculas. */
export function tagColorOf(
  tagColors: Record<string, CardColor>,
  tag: string,
): CardColor | undefined {
  if (tagColors[tag]) return tagColors[tag];
  const lower = tag.toLocaleLowerCase('pt-BR');
  const key = Object.keys(tagColors).find((k) => k.toLocaleLowerCase('pt-BR') === lower);
  return key ? tagColors[key] : undefined;
}
