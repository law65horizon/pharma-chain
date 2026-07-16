// src/services/recall.ts
// pallet_recall service layer. This pallet previously had zero frontend
// surface - no types, no service, no components.

import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';
import { web3FromAddress } from '@polkadot/extension-dapp';
import blockchainService from './blockChain';
import {
  RecallRecord,
  RecallNotification,
  RecallClass,
  RecallStatus,
  InitiatorType,
  RecallResult,
  TransactionResult,
} from '../types';

// affected_batches is a BoundedVec<u64, ConstU32<50>> on-chain. A
// product-wide recall must be chunked client-side into calls of at most
// this many batch IDs - see pallet_recall's "Known Gaps" note.
const MAX_BATCHES_PER_RECALL_CALL = 50;

class RecallService {
  async getRecall(recallId: number): Promise<RecallRecord | null> {
    try {
      const api = blockchainService.getApi();
      const recall = await api.query.recall.recalls(recallId) as any;

      if (recall.isNone) {
        return null;
      }

      const r = recall.unwrap();
      return {
        recallId: r.recallId.toNumber(),
        productId: r.productId.toNumber(),
        affectedBatches: r.affectedBatches.map((b: any) => b.toNumber()),
        class: r.class.toString() as RecallClass,
        reason: r.reason.toUtf8(),
        initiatorType: r.initiatorType.toString() as InitiatorType,
        initiatedByAccount: r.initiatedByAccount.toString(),
        initiatedByOrg: r.initiatedByOrg.toNumber(),
        status: r.status.toString() as RecallStatus,
        totalRecalledQuantity: r.totalRecalledQuantity.toNumber(),
        initiatedAt: r.initiatedAt.toNumber(),
        terminatedAt: r.terminatedAt.isSome ? r.terminatedAt.unwrap().toNumber() : null,
        terminationNotes: r.terminationNotes.isSome ? r.terminationNotes.unwrap().toUtf8() : null,
      };
    } catch (error) {
      console.error('Error fetching recall:', error);
      throw error;
    }
  }

  /**
   * Regulator-facing global view. No global "all recalls" storage item
   * exists on chain, only NextRecallId plus per-id lookups. Fine at
   * demo/MVP scale - a real indexer would replace this for production.
   */
  async getAllRecalls(): Promise<RecallRecord[]> {
    try {
      const api = blockchainService.getApi();
      const nextId: any = await api.query.recall.nextRecallId();
      const count = nextId.toNumber();

      const ids = Array.from({ length: count }, (_, i) => i);
      const recalls = await Promise.all(ids.map((id) => this.getRecall(id)));
      return recalls.filter((r): r is RecallRecord => r !== null);
    } catch (error) {
      console.error('Error fetching all recalls:', error);
      throw error;
    }
  }

  async getRecallsByProduct(productId: number): Promise<RecallRecord[]> {
    try {
      const api = blockchainService.getApi();
      const recallIds: any = await api.query.recall.recallsByProduct(productId);

      const recalls = await Promise.all(
        recallIds.map((id: any) => this.getRecall(id.toNumber()))
      );

      return recalls.filter((r): r is RecallRecord => r !== null);
    } catch (error) {
      console.error('Error fetching recalls by product:', error);
      throw error;
    }
  }

  /**
   * Unacknowledged (or all) recall notifications for an org. Used on app
   * load to decide whether to show a blocking recall modal.
   */
  async getNotificationsForOrg(orgId: number, onlyUnacknowledged = false): Promise<RecallNotification[]> {
    try {
      const api = blockchainService.getApi();
      const entries = await api.query.recall.recallNotifications.entries(orgId);

      const notifications = entries.map(([key, value]: [any, any]) => {
        const n = value.unwrap();
        return {
          recallId: key.args[1].toNumber(),
          productId: n.productId.toNumber(),
          affectedBatchIds: n.affectedBatchIds.map((b: any) => b.toNumber()),
          class: n.class.toString() as RecallClass,
          notifiedAt: n.notifiedAt.toNumber(),
          acknowledged: typeof n.acknowledged?.isTrue === 'boolean' ? n.acknowledged.isTrue : Boolean(n.acknowledged),
        } as RecallNotification;
      });

      return onlyUnacknowledged ? notifications.filter((n) => !n.acknowledged) : notifications;
    } catch (error) {
      console.error('Error fetching recall notifications:', error);
      throw error;
    }
  }

  private submitTx(
    tx: any,
    account: InjectedAccountWithMeta,
    injectorSigner: any,
    onEvents?: (events: any[], resolve: (v: any) => void, blockHash: string) => void
  ): Promise<TransactionResult> {
    const api = blockchainService.getApi();
    return new Promise((resolve, reject) => {
      tx.signAndSend(
        account.address,
        { signer: injectorSigner },
        ({ status, events, dispatchError }: any) => {
          if (dispatchError) {
            if (dispatchError.isModule) {
              const decoded = api.registry.findMetaError(dispatchError.asModule);
              const { docs, name, section } = decoded;
              reject(new Error(`${section}.${name}: ${docs.join(' ')}`));
            } else {
              reject(new Error(dispatchError.toString()));
            }
            return;
          }

          if (status.isInBlock) {
            const blockHash = status.asInBlock.toHex();
            if (onEvents) {
              onEvents(events, resolve, blockHash);
            } else {
              resolve({ blockHash });
            }
          }
        }
      ).catch(reject);
    });
  }

  /**
   * Initiate a recall for an explicit list of batch IDs (single call,
   * must be <= 50 batches - the on-chain BoundedVec limit).
   */
  async initiateRecall(
    account: InjectedAccountWithMeta,
    productId: number,
    affectedBatches: number[],
    recallClass: RecallClass,
    reason: string
  ): Promise<RecallResult> {
    if (affectedBatches.length > MAX_BATCHES_PER_RECALL_CALL) {
      throw new Error(
        `initiateRecall accepts at most ${MAX_BATCHES_PER_RECALL_CALL} batch IDs per call. ` +
        `Use initiateProductRecall() for a full product-wide recall.`
      );
    }

    const api = blockchainService.getApi();
    const injector = await web3FromAddress(account.address);
    const tx = api.tx.recall.initiateRecall(productId, affectedBatches, recallClass, reason);

    return this.submitTx(tx, account, injector.signer, (events, resolve, blockHash) => {
      const recallEvent = events.find(
        ({ event }: any) => event.section === 'recall' && event.method === 'RecallInitiated'
      );
      if (recallEvent) {
        const [recallId]: any = recallEvent.event.data;
        resolve({ blockHash, recallId: recallId.toNumber() });
      } else {
        resolve({ blockHash });
      }
    }) as Promise<RecallResult>;
  }

  /**
   * Product-wide recall: there is no `initiate_product_recall` extrinsic on
   * chain (see pallet_recall's "Known Gaps"). This enumerates every batch
   * for the product client-side and submits it in chunks of <= 50.
   *
   * Each chunk is its own recall record with its own recall_id - the
   * returned array preserves that. Callers that need "the recall" as a
   * single concept should treat this as N linked recalls for the same
   * product/reason, not one.
   */
  async initiateProductRecall(
    account: InjectedAccountWithMeta,
    productId: number,
    allBatchIds: number[],
    recallClass: RecallClass,
    reason: string
  ): Promise<RecallResult[]> {
    const results: RecallResult[] = [];
    for (let i = 0; i < allBatchIds.length; i += MAX_BATCHES_PER_RECALL_CALL) {
      const chunk = allBatchIds.slice(i, i + MAX_BATCHES_PER_RECALL_CALL);
      // Submitted sequentially and awaited so each recall_id is known before
      // the next chunk is signed - avoids nonce races in the wallet extension.
      const result = await this.initiateRecall(account, productId, chunk, recallClass, reason);
      results.push(result);
    }
    return results;
  }

  async submitReconciliation(
    account: InjectedAccountWithMeta,
    recallId: number,
    quarantinedQuantity: number,
    consumedQuantity: number
  ): Promise<TransactionResult> {
    const api = blockchainService.getApi();
    const injector = await web3FromAddress(account.address);
    const tx = api.tx.recall.submitReconciliation(recallId, quarantinedQuantity, consumedQuantity);
    return this.submitTx(tx, account, injector.signer);
  }

  /**
   * Regulator only. Does NOT un-recall batches - Recalled is terminal on
   * individual batches. This only closes the recall process/record.
   */
  async terminateRecall(
    account: InjectedAccountWithMeta,
    recallId: number,
    terminationNotes: string
  ): Promise<TransactionResult> {
    const api = blockchainService.getApi();
    const injector = await web3FromAddress(account.address);
    const tx = api.tx.recall.terminateRecall(recallId, terminationNotes);
    return this.submitTx(tx, account, injector.signer);
  }

  async acknowledgeRecallNotification(
    account: InjectedAccountWithMeta,
    recallId: number
  ): Promise<TransactionResult> {
    const api = blockchainService.getApi();
    const injector = await web3FromAddress(account.address);
    const tx = api.tx.recall.acknowledgeRecallNotification(recallId);
    return this.submitTx(tx, account, injector.signer);
  }
}

export default new RecallService();
