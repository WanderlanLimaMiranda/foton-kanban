import type { WorkItem } from '@foton/shared';
import { createContext, useContext } from 'react';

/** Ações extras do menu do cartão; ausentes quando a pessoa só pode ler. */
export interface CardMenuActions {
  onTransfer?: (item: WorkItem) => void;
}

export const CardMenuContext = createContext<CardMenuActions>({});
export const useCardMenu = () => useContext(CardMenuContext);
