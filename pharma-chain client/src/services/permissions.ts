// src/services/permissions.ts
// FIXED VERSION with proper signer handling

import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';
import { web3FromAddress } from '@polkadot/extension-dapp';
import blockchainService from './blockChain';
import { Organization, OrganizationType, OrganizationStatus, TransactionResult } from '../types';

class PermissionsService {
  async getOrganization(orgId: number): Promise<Organization | null> {
    try {
      const api = blockchainService.getApi();
      const org = await api.query.permissions.organizations(orgId) as any;
      
      if (!org || org.isEmpty || (org.isNone && org.isNone)) {
        return null;
      }

      const orgData = org.unwrapOr ? org.unwrapOr(null) : org;
      if (!orgData) return null;

      return {
        orgId: orgData.orgId.toNumber(),
        name: orgData.name.toUtf8(),
        orgType: orgData.orgType.toString() as OrganizationType,
        accountId: orgData.accountId.toString(),
        status: orgData.status.toString() as OrganizationStatus,
        createdAt: orgData.createdAt.toNumber(),
      };
    } catch (error) {
      console.error('Error fetching organization:', error);
      throw error;
    }
  }

  async getOrgByAccount(accountId: string): Promise<Organization | null> {
    try {
      const api = blockchainService.getApi();
      const orgIdOption = await api.query.permissions.accountToOrg(accountId) as any;
      
      if (!orgIdOption || orgIdOption.isEmpty || (orgIdOption.isNone && orgIdOption.isNone)) {
        return null;
      }

      const orgIdValue = orgIdOption.unwrapOr ? orgIdOption.unwrapOr(null) : orgIdOption;
      if (!orgIdValue) return null;

      const orgId = orgIdValue.toNumber();
      return await this.getOrganization(orgId);
    } catch (error) {
      console.error('Error fetching organization by account:', error);
      throw error;
    }
  }

  async getOrgsByType(orgType: OrganizationType): Promise<Organization[]> {
    try {
      const api = blockchainService.getApi();
      const orgIds: any = await api.query.permissions.organizationsByType(orgType);
      
      const organizations = await Promise.all(
        orgIds.map((id: any) => this.getOrganization(id.toNumber()))
      );

      return organizations.filter((org: any): org is Organization => org !== null);
    } catch (error) {
      console.error('Error fetching organizations by type:', error);
      throw error;
    }
  }

  async registerOrganization(
    account: InjectedAccountWithMeta,
    accountId: string,
    name: string,
    orgType: OrganizationType
  ): Promise<TransactionResult & { orgId?: number }> {
    try {
      const api = blockchainService.getApi();
      
      // CRITICAL FIX: Get the injector from the account's address
      const injector = await web3FromAddress(account.address);
      
      return new Promise((resolve, reject) => {
        api.tx.permissions
          .registerOrganization(accountId, name, orgType)
          .signAndSend(
            account.address,
            { signer: injector.signer }, // CRITICAL: Pass the signer explicitly
            ({ status, events, dispatchError }) => {
              if (status.isInBlock) {
                console.log(`Transaction included in block hash: ${status.asInBlock.toHex()}`);
              }

              if (status.isFinalized) {
                console.log(`Transaction finalized at blockHash ${status.asFinalized.toHex()}`);
                
                if (dispatchError) {
                  if (dispatchError.isModule) {
                    const decoded = api.registry.findMetaError(dispatchError.asModule);
                    const { docs, name, section } = decoded;
                    reject(new Error(`${section}.${name}: ${docs.join(' ')}`));
                  } else {
                    reject(new Error(dispatchError.toString()));
                  }
                } else {
                  const orgEvent = events.find(
                    ({ event }) =>
                      event.section === 'permissions' &&
                      event.method === 'OrganizationRegistered'
                  );

                  if (orgEvent) {
                    const [orgId]: any = orgEvent.event.data;
                    resolve({
                      blockHash: status.asFinalized.toHex(),
                      orgId: orgId.toNumber(),
                    });
                  } else {
                    resolve({ blockHash: status.asFinalized.toHex() });
                  }
                }
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error registering organization:', error);
      throw error;
    }
  }
}

export default new PermissionsService();