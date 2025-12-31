import {create} from 'zustand'
import { Organization } from '../types';
import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';


interface Authstate {
    selectedAccount: InjectedAccountWithMeta | null,
    organization: Organization | null,
    isLoadingOrg: boolean,

    setAuth: (seletedAccount: InjectedAccountWithMeta, organization: Organization) => void;
    clearAuth: () => void;
}

export const useAuthStore = create<Authstate>((set, get) => ({
    selectedAccount: null,
    organization:null,
    isLoadingOrg: true,

    setAuth: (selectedAccount, organization) => {
        try {
            set({selectedAccount, organization, isLoadingOrg: false})
        } catch (error) {
            console.error("failed to set auth:", error)
        }
    },

    clearAuth: () => {
        set({
            selectedAccount: null,
            isLoadingOrg: false,
            organization: null
        })
    }
}))