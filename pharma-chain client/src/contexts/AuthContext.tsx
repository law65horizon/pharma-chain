// ============================================
// src/contexts/AuthContext.tsx
// Updated with persistent authentication
// ============================================

import React, { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import { web3Accounts, web3Enable, web3FromAddress } from '@polkadot/extension-dapp';
import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';
import permissionsService from '../services/permissions';
import { useBlockchain } from './BlockChainContext';
import { AuthContextType, Organization, OrganizationType } from '../types';

const AuthContext = createContext<AuthContextType | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

// Storage keys
const STORAGE_KEYS = {
  SELECTED_ACCOUNT: 'pharma_selected_account',
  LAST_LOGIN: 'pharma_last_login',
};

// Helper to save account to localStorage
const saveAccountToStorage = (account: InjectedAccountWithMeta) => {
  try {
    localStorage.setItem(STORAGE_KEYS.SELECTED_ACCOUNT, JSON.stringify({
      address: account.address,
      meta: account.meta,
    }));
    localStorage.setItem(STORAGE_KEYS.LAST_LOGIN, new Date().toISOString());
  } catch (error) {
    console.error('Error saving account to storage:', error);
  }
};

// Helper to load account from localStorage
const loadAccountFromStorage = (): { address: string; meta: any } | null => {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.SELECTED_ACCOUNT);
    if (!stored) return null;
    return JSON.parse(stored);
  } catch (error) {
    console.error('Error loading account from storage:', error);
    return null;
  }
};

// Helper to clear storage
const clearStorage = () => {
  try {
    localStorage.removeItem(STORAGE_KEYS.SELECTED_ACCOUNT);
    localStorage.removeItem(STORAGE_KEYS.LAST_LOGIN);
  } catch (error) {
    console.error('Error clearing storage:', error);
  }
};

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const { isConnected } = useBlockchain();
  const [accounts, setAccounts] = useState<InjectedAccountWithMeta[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<InjectedAccountWithMeta | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [isLoadingOrg, setIsLoadingOrg] = useState<boolean>(false);
  const [extensionEnabled, setExtensionEnabled] = useState<boolean>(false);
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);

  const enableExtension = useCallback(async (): Promise<InjectedAccountWithMeta[]> => {
    try {
      const extensions = await web3Enable('Pharma Supply Chain');
      if (extensions.length === 0) {
        throw new Error('No extension found. Please install Polkadot.js extension.');
      }
      setExtensionEnabled(true);
      
      const allAccounts = await web3Accounts();
      setAccounts(allAccounts);
      
      return allAccounts;
    } catch (error) {
      console.error('Error enabling extension:', error);
      throw error;
    }
  }, []);

  const loadOrganization = useCallback(async (accountAddress: string): Promise<Organization | null> => {
    if (!isConnected || !accountAddress) return null;

    setIsLoadingOrg(true);
    try {
      const org = await permissionsService.getOrgByAccount(accountAddress);
      setOrganization(org);
      return org;
    } catch (error) {
      console.error('Error loading organization:', error);
      setOrganization(null);
      return null;
    } finally {
      setIsLoadingOrg(false);
    }
  }, [isConnected]);

  const selectAccount = useCallback(async (account: InjectedAccountWithMeta): Promise<void> => {
    setSelectedAccount(account);
    saveAccountToStorage(account);
    
    if (account && isConnected) {
      await loadOrganization(account.address);
    }
  }, [isConnected, loadOrganization]);

  const logout = useCallback((): void => {
    setSelectedAccount(null);
    setOrganization(null);
    clearStorage();
  }, []);

  const getInjector = useCallback(async () => {
    if (!selectedAccount) {
      throw new Error('No account selected');
    }
    const injector = await web3FromAddress(selectedAccount.address);
    return injector;
  }, [selectedAccount]);

  const getRole = useCallback((): OrganizationType | null => {
    if (!organization) return null;
    return organization.orgType;
  }, [organization]);

  const hasRole = useCallback((role: OrganizationType): boolean => {
    return getRole() === role;
  }, [getRole]);

  // Restore session on mount
  useEffect(() => {
    const restoreSession = async () => {
      try {
        setIsRestoringSession(true);

        // Check if blockchain is connected
        if (!isConnected) {
          setIsRestoringSession(false);
          return;
        }

        // Load stored account
        const storedAccount = loadAccountFromStorage();
        if (!storedAccount) {
          setIsRestoringSession(false);
          return;
        }

        // Enable extension
        const allAccounts = await enableExtension();
        if (allAccounts.length === 0) {
          clearStorage();
          setIsRestoringSession(false);
          return;
        }

        // Find the matching account
        const matchingAccount = allAccounts.find(
          acc => acc.address === storedAccount.address
        );

        if (!matchingAccount) {
          console.warn('Stored account not found in extension, clearing storage');
          clearStorage();
          setIsRestoringSession(false);
          return;
        }

        // Restore the selected account
        setSelectedAccount(matchingAccount);

        // Load organization
        await loadOrganization(matchingAccount.address);

        console.log('Session restored successfully');
      } catch (error) {
        console.error('Error restoring session:', error);
        clearStorage();
      } finally {
        setIsRestoringSession(false);
      }
    };

    restoreSession();
  }, [isConnected, enableExtension, loadOrganization]);

  const value: AuthContextType = {
    accounts,
    selectedAccount,
    organization,
    isLoadingOrg: isLoadingOrg || isRestoringSession,
    extensionEnabled,
    enableExtension,
    selectAccount,
    logout,
    getInjector,
    getRole,
    hasRole,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};