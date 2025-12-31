// ============================================
// src/contexts/BlockchainContext.tsx
// ============================================

import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { ApiPromise } from '@polkadot/api';
import blockchainService from '../services/blockChain';
import { BlockchainContextType } from '../types/index';

const BlockchainContext = createContext<BlockchainContextType | null>(null);

interface BlockchainProviderProps {
  children: ReactNode;
}

export const BlockchainProvider: React.FC<BlockchainProviderProps> = ({ children }) => {
  const [api, setApi] = useState<ApiPromise | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [currentBlock, setCurrentBlock] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(async (wsUrl?: string) => {
    setIsConnecting(true);
    setError(null);

    try {
      const connectedApi = await blockchainService.connect(wsUrl);
      setApi(connectedApi);
      setIsConnected(true);

      const unsubscribe = await blockchainService.subscribeNewHeads((header) => {
        setCurrentBlock(header.number.toNumber());
      });

      return unsubscribe;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      setError(errorMessage);
      setIsConnected(false);
      throw err;
    } finally {
      setIsConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    await blockchainService.disconnect();
    setApi(null);
    setIsConnected(false);
    setCurrentBlock(0);
    setError(null);
  }, []);

  const value: BlockchainContextType = {
    api,
    isConnected,
    isConnecting,
    currentBlock,
    error,
    connect,
    disconnect,
  };

  return (
    <BlockchainContext.Provider value={value}>
      {children}
    </BlockchainContext.Provider>
  );
};

export const useBlockchain = (): BlockchainContextType => {
  const context = useContext(BlockchainContext);
  if (!context) {
    throw new Error('useBlockchain must be used within BlockchainProvider');
  }
  return context;
};

