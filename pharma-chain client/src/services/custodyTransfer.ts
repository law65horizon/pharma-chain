// src/services/custodyTransfer.ts
// FIXED VERSION with proper signer handling

import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';
import { web3FromAddress } from '@polkadot/extension-dapp';
import blockchainService from './blockChain';
import { CustodyTransfer, TransferStatus, BatchStatus, TransferResult, TransactionResult } from '../types';

class CustodyTransferService {
  async getTransfer(transferId: number): Promise<CustodyTransfer | null> {
    try {
      const api = blockchainService.getApi();
      const transfer = await api.query.custodyTransfer.transfers(transferId) as any;
      
      if (transfer.isNone) {
        return null;
      }

      const transferData = transfer.unwrap();
      return {
        transferId: transferData.transferId.toNumber(),
        batchId: transferData.batchId.toNumber(),
        fromOrgId: transferData.fromOrgId.toNumber(),
        toOrgId: transferData.toOrgId.toNumber(),
        initiatedAt: transferData.initiatedAt.toNumber(),
        acceptedAt: transferData.acceptedAt.isSome ? transferData.acceptedAt.unwrap().toNumber() : null,
        rejectedAt: transferData.rejectedAt.isSome ? transferData.rejectedAt.unwrap().toNumber() : null,
        status: transferData.status.toString() as TransferStatus,
        notes: transferData.notes.toUtf8(),
        rejectionReason: transferData.rejectionReason.isSome ? transferData.rejectionReason.unwrap().toUtf8() : null,
        // previousBatchStatus: "Active" as BatchStatus,
        previousBatchStatus: transferData.prevBatchStatus.toString() as BatchStatus,
      };
    } catch (error) {
      console.error('Error fetching transfer:', error);
      throw error;
    }
  }

  async getPendingTransfers(orgId: number): Promise<CustodyTransfer[]> {
    try {
      const api = blockchainService.getApi();
      const transferIds: any = await api.query.custodyTransfer.pendingTransfersFor(orgId);
      
      const transfers = await Promise.all(
        transferIds.map((id: any) => this.getTransfer(id.toNumber()))
      );

      return transfers.filter((transfer: CustodyTransfer): transfer is CustodyTransfer => transfer !== null);
    } catch (error) {
      console.error('Error fetching pending transfers:', error);
      throw error;
    }
  }

  async getTransferHistory(batchId: number): Promise<CustodyTransfer[]> {
    try {
      const api = blockchainService.getApi();
      const transferIds: any = await api.query.custodyTransfer.transferHistory(batchId);
      
      const transfers = await Promise.all(
        transferIds.map((id: any) => this.getTransfer(id.toNumber()))
      );

      return transfers.filter((transfer: CustodyTransfer): transfer is CustodyTransfer => transfer !== null);
    } catch (error) {
      console.error('Error fetching transfer history:', error);
      throw error;
    }
  }

  async initiateTransfer(
    account: InjectedAccountWithMeta,
    batchId: number,
    toOrgId: number,
    notes: string
  ): Promise<TransferResult> {
    try {
      const api = blockchainService.getApi();

      // CRITICAL FIX: Get the injector from the account's address
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.custodyTransfer
          .initiateTransfer(batchId, toOrgId, notes)
          .signAndSend(
            account.address,
            { signer: injector.signer }, // CRITICAL: Pass the signer explicitly
            ({ status, events, dispatchError }) => {
              if (status.isInBlock) {
                console.log(`Transaction included at blockHash ${status.asInBlock}`);
              }

              if (status.isFinalized) {
                console.log(`Transaction finalized at blockHash ${status.asFinalized}`);
                
                if (dispatchError) {
                  if (dispatchError.isModule) {
                    const decoded = api.registry.findMetaError(dispatchError.asModule);
                    const { docs, name, section } = decoded;
                    reject(new Error(`${section}.${name}: ${docs.join(' ')}`));
                  } else {
                    reject(new Error(dispatchError.toString()));
                  }
                } else {
                  const transferEvent = events.find(
                    ({ event }) =>
                      event.section === 'custodyTransfer' &&
                      event.method === 'TransferInitiated'
                  );

                  if (transferEvent) {
                    const [transferId]: any = transferEvent.event.data;
                    resolve({
                      blockHash: status.asFinalized.toHex(),
                      transferId: transferId.toNumber(),
                    });
                  } else {
                    resolve({
                      blockHash: status.asFinalized.toHex(),
                      transferId: -1,
                    });
                  }
                }
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error initiating transfer:', error);
      throw error;
    }
  }

  async acceptTransfer(
    account: InjectedAccountWithMeta,
    transferId: number
  ): Promise<TransactionResult> {
    try {
      const api = blockchainService.getApi();

      // CRITICAL FIX: Get the injector from the account's address
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.custodyTransfer
          .acceptTransfer(transferId)
          .signAndSend(
            account.address,
            { signer: injector.signer }, // CRITICAL: Pass the signer explicitly
            ({ status, dispatchError }) => {
              if (status.isInBlock) {
                console.log(`Transaction included at blockHash ${status.asInBlock}`);
              }

              if (status.isFinalized) {
                console.log(`Transaction finalized at blockHash ${status.asFinalized}`);
                
                if (dispatchError) {
                  if (dispatchError.isModule) {
                    const decoded = api.registry.findMetaError(dispatchError.asModule);
                    const { docs, name, section } = decoded;
                    reject(new Error(`${section}.${name}: ${docs.join(' ')}`));
                  } else {
                    reject(new Error(dispatchError.toString()));
                  }
                } else {
                  resolve({ blockHash: status.asFinalized.toHex() });
                }
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error accepting transfer:', error);
      throw error;
    }
  }

  async rejectTransfer(
    account: InjectedAccountWithMeta,
    transferId: number,
    custodianAccount: string,
    reason: string
  ): Promise<TransactionResult> {
    try {
      const api = blockchainService.getApi();

      // CRITICAL FIX: Get the injector from the account's address
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.custodyTransfer
          .rejectTransfer(transferId, custodianAccount, reason)
          .signAndSend(
            account.address,
            { signer: injector.signer }, // CRITICAL: Pass the signer explicitly
            ({ status, dispatchError }) => {
              if (status.isInBlock) {
                console.log(`Transaction included at blockHash ${status.asInBlock}`);
              }

              if (status.isFinalized) {
                console.log(`Transaction finalized at blockHash ${status.asFinalized}`);
                
                if (dispatchError) {
                  if (dispatchError.isModule) {
                    const decoded = api.registry.findMetaError(dispatchError.asModule);
                    const { docs, name, section } = decoded;
                    reject(new Error(`${section}.${name}: ${docs.join(' ')}`));
                  } else {
                    reject(new Error(dispatchError.toString()));
                  }
                } else {
                  resolve({ blockHash: status.asFinalized.toHex() });
                }
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error rejecting transfer:', error);
      throw error;
    }
  }
}

export default new CustodyTransferService();