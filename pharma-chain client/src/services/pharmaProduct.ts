// src/services/pharmaProduct.ts
// FIXED VERSION with proper signer handling

import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';
import { web3FromAddress } from '@polkadot/extension-dapp';
import blockchainService from './blockChain';
import {
  DrugProduct,
  Batch,
  BatchStatus,
  RegisterProductFormData,
  CreateBatchFormData,
  ProductResult,
  BatchResult,
  TransactionResult,
} from '../types';

class PharmaProductService {
  async getProduct(productId: number): Promise<DrugProduct | null> {
    try {
      const api = blockchainService.getApi();
      const product = await api.query.pharmaProduct.products(productId) as any;
      
      if (!product || product.isEmpty || (product.isNone && product.isNone)) {
        return null;
      }

      const productData = product.unwrapOr ? product.unwrapOr(null) : product;
      if (!productData) return null;

      return {
        productId: productData.productId.toNumber(),
        manufacturerOrgId: productData.manufacturerOrgId.toNumber(),
        genericName: productData.genericName.toUtf8(),
        brandName: productData.brandName.toUtf8(),
        dosageForm: productData.dosageForm.toUtf8(),
        strength: productData.strength.toUtf8(),
        ndcCode: productData.ndcCode.toUtf8(),
        storageTempMin: productData.storageTempMin.toNumber(),
        storageTempMax: productData.storageTempMax.toNumber(),
        createdAt: productData.createdAt.toNumber(),
      };
    } catch (error) {
      console.error('Error fetching product:', error);
      throw error;
    }
  }

  async getBatch(batchId: number): Promise<Batch | null> {
    try {
      const api = blockchainService.getApi();
      const batch = await api.query.pharmaProduct.batches(batchId) as any;
      
      if (!batch || batch.isEmpty || (batch.isNone && batch.isNone)) {
        return null;
      }

      const batchData = batch.unwrapOr ? batch.unwrapOr(null) : batch;
      if (!batchData) return null;

      return {
        batchId: batchData.batchId.toNumber(),
        productId: batchData.productId.toNumber(),
        manufacturingDate: batchData.manufacturingDate.toNumber(),
        expirationDate: batchData.expirationDate.toNumber(),
        quantity: batchData.quantity.toNumber(),
        manufacturingFacility: batchData.manufacturingFacility.toUtf8(),
        currentCustodianOrgId: batchData.currentCustodianOrgId.toNumber(),
        status: batchData.status.toString() as BatchStatus,
        createdAt: batchData.createdAt.toNumber(),
      };
    } catch (error) {
      console.error('Error fetching batch:', error);
      throw error;
    }
  }

  async getProductsByManufacturer(orgId: number): Promise<DrugProduct[]> {
    try {
      const api = blockchainService.getApi();
      const productIds: any = await api.query.pharmaProduct.productsByManufacturer(orgId);
      
      const products = await Promise.all(
        productIds.map((id: any) => this.getProduct(id.toNumber()))
      );

      return products.filter((product: DrugProduct): product is DrugProduct => product !== null);
    } catch (error) {
      console.error('Error fetching products by manufacturer:', error);
      throw error;
    }
  }

  async getBatchesByProduct(productId: number): Promise<Batch[]> {
    try {
      const api = blockchainService.getApi();
      const batchIds: any = await api.query.pharmaProduct.batchesByProduct(productId);

      const batches = await Promise.all(
        batchIds.map((id: any) => this.getBatch(id.toNumber()))
      );

      return batches.filter((batch): batch is Batch => batch !== null);
    } catch (error) {
      console.error('Error fetching batches by product:', error);
      throw error;
    }
  }

  async getBatchesByCustodian(orgId: number): Promise<Batch[]> {
    try {
      const api = blockchainService.getApi();
      const batchIds: any = await api.query.pharmaProduct.batchesByCustodian(orgId);
      
      const batches = await Promise.all(
        batchIds.map((id: any) => this.getBatch(id.toNumber()))
      );

      return batches.filter((batch): batch is Batch => batch !== null);
    } catch (error) {
      console.error('Error fetching batches by custodian:', error);
      throw error;
    }
  }

  /**
   * Regulator-facing: there is no global "all products" storage item on
   * chain, only the NextProductId counter plus per-id lookups. This walks
   * 0..nextProductId and queries each. Fine at demo/MVP scale; a real
   * indexer (subscribing to ProductRegistered) would replace this for
   * production-sized product catalogs.
   */
  async getAllProducts(): Promise<DrugProduct[]> {
    try {
      const api = blockchainService.getApi();
      const nextId: any = await api.query.pharmaProduct.nextProductId();
      const count = nextId.toNumber();

      const ids = Array.from({ length: count }, (_, i) => i);
      const products = await Promise.all(ids.map((id) => this.getProduct(id)));
      return products.filter((p): p is DrugProduct => p !== null);
    } catch (error) {
      console.error('Error fetching all products:', error);
      throw error;
    }
  }

  /** Same caveat as getAllProducts() - walks NextBatchId. */
  async getAllBatches(): Promise<Batch[]> {
    try {
      const api = blockchainService.getApi();
      const nextId: any = await api.query.pharmaProduct.nextBatchId();
      const count = nextId.toNumber();

      const ids = Array.from({ length: count }, (_, i) => i);
      const batches = await Promise.all(ids.map((id) => this.getBatch(id)));
      return batches.filter((b): b is Batch => b !== null);
    } catch (error) {
      console.error('Error fetching all batches:', error);
      throw error;
    }
  }

  async registerProduct(
    account: InjectedAccountWithMeta,
    params: RegisterProductFormData
  ): Promise<ProductResult> {
    try {
      const api = blockchainService.getApi();
      const { genericName, brandName, dosageForm, strength, ndcCode, storageTempMin, storageTempMax } = params;

      // CRITICAL FIX: Get the injector from the account's address
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.pharmaProduct
          .registerProduct(
            genericName,
            brandName,
            dosageForm,
            strength,
            ndcCode,
            storageTempMin,
            storageTempMax
          )
          .signAndSend(
            account.address,
            { signer: injector.signer }, // CRITICAL: Pass the signer explicitly
            ({ status, events, dispatchError }) => {
              // Resolve as soon as the extrinsic is InBlock - do not make the
              // user wait for finalization for normal operations (block time is 6s).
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
                console.log(`Transaction included at blockHash ${status.asInBlock}`);

                const productEvent = events.find(
                  ({ event }) =>
                    event.section === 'pharmaProduct' &&
                    event.method === 'ProductRegistered'
                );

                if (productEvent) {
                  const [productId]: any = productEvent.event.data;
                  resolve({
                    blockHash: status.asInBlock.toHex(),
                    productId: productId.toNumber(),
                  });
                } else {
                  resolve({
                    blockHash: status.asInBlock.toHex(),
                    productId: -1,
                  });
                }
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error registering product:', error);
      throw error;
    }
  }

  async createBatch(
  account: InjectedAccountWithMeta,
  params: CreateBatchFormData
): Promise<BatchResult> {
  const api = blockchainService.getApi();
  const {
    productId,
    manufacturingDate,
    expirationDate,
    quantity,
    manufacturingFacility
  } = params;

  const injector = await web3FromAddress(account.address);

  return new Promise(async (resolve, reject) => {
    let unsub: (() => void) | undefined;

    try {
      unsub = await api.tx.pharmaProduct
        .createBatch(
          productId,
          manufacturingDate,
          expirationDate,
          quantity,
          manufacturingFacility
        )
        .signAndSend(
          account.address,
          { signer: injector.signer },
          ({ status, events, dispatchError }) => {

            // ❌ Fail fast
            if (dispatchError) {
              if (dispatchError.isModule) {
                const decoded = api.registry.findMetaError(
                  dispatchError.asModule
                );
                const { section, name, docs } = decoded;
                reject(
                  new Error(`${section}.${name}: ${docs.join(' ')}`)
                );
              } else {
                reject(new Error(dispatchError.toString()));
              }

              unsub?.();
              return;
            }

            // ✅ FAST SUCCESS (same as polkadot.js)
            if (status.isInBlock) {
              let batchId = -1;

              const batchEvent:any = events.find(
                ({ event }) =>
                  event.section === 'pharmaProduct' &&
                  event.method === 'BatchCreated'
              );

              if (batchEvent) {
                batchId = batchEvent.event.data[0].toNumber();
              }

              resolve({
                blockHash: status.asInBlock.toHex(),
                batchId
              });

              unsub?.();
            }
          }
        );
    } catch (error) {
      unsub?.();
      reject(error);
    }
  });
}

  async updateBatchStatus(
    account: InjectedAccountWithMeta,
    batchId: number,
    newStatus: BatchStatus
  ): Promise<TransactionResult> {
    try {
      const api = blockchainService.getApi();

      // CRITICAL FIX: Get the injector from the account's address
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.pharmaProduct
          .updateBatchStatus(batchId, newStatus)
          .signAndSend(
            account.address,
            { signer: injector.signer }, // CRITICAL: Pass the signer explicitly
            ({ status, dispatchError }) => {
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
                console.log(`Transaction included at blockHash ${status.asInBlock}`);
                resolve({ blockHash: status.asInBlock.toHex() });
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error updating batch status:', error);
      throw error;
    }
  }

  // ---------------------------------------------------------------------
  // Regulator-only extrinsics
  // ---------------------------------------------------------------------

  /**
   * Flag a batch for inspection, moving it to Quarantined.
   * Regulator only. `reason` is mandatory and recorded on-chain.
   * Valid only from Active or InTransit.
   */
  async flagBatchForInspection(
    account: InjectedAccountWithMeta,
    batchId: number,
    reason: string
  ): Promise<TransactionResult> {
    try {
      const api = blockchainService.getApi();
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.pharmaProduct
          .flagBatchForInspection(batchId, reason)
          .signAndSend(
            account.address,
            { signer: injector.signer },
            ({ status, dispatchError }) => {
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
                resolve({ blockHash: status.asInBlock.toHex() });
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error flagging batch for inspection:', error);
      throw error;
    }
  }

  /**
   * Release a quarantined batch back to Active. Regulator only.
   * `notes` is mandatory and must document the investigation performed.
   * Only valid from Quarantined.
   */
  async releaseQuarantine(
    account: InjectedAccountWithMeta,
    batchId: number,
    notes: string
  ): Promise<TransactionResult> {
    try {
      const api = blockchainService.getApi();
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.pharmaProduct
          .releaseQuarantine(batchId, notes)
          .signAndSend(
            account.address,
            { signer: injector.signer },
            ({ status, dispatchError }) => {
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
                resolve({ blockHash: status.asInBlock.toHex() });
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error releasing quarantine:', error);
      throw error;
    }
  }

  // ---------------------------------------------------------------------
  // Pharmacy-only extrinsic
  // ---------------------------------------------------------------------

  /**
   * Settle a dispensing period for a batch. This is a periodic settlement,
   * not a per-sale call - label any UI around this "Submit Dispensing Report",
   * not "Record Sale". Only valid while the batch is Active and unexpired;
   * auto-transitions the batch to Dispensed once fully consumed.
   */
  async dispenseUnits(
    account: InjectedAccountWithMeta,
    batchId: number,
    quantity: number
  ): Promise<TransactionResult & { dispensedQuantity?: number; remaining?: number }> {
    try {
      const api = blockchainService.getApi();
      const injector = await web3FromAddress(account.address);

      return new Promise((resolve, reject) => {
        api.tx.pharmaProduct
          .dispenseUnits(batchId, quantity)
          .signAndSend(
            account.address,
            { signer: injector.signer },
            ({ status, events, dispatchError }) => {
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
                const dispensedEvent = events.find(
                  ({ event }) =>
                    event.section === 'pharmaProduct' &&
                    event.method === 'UnitsDispensed'
                );

                if (dispensedEvent) {
                  const data: any = dispensedEvent.event.data;
                  resolve({
                    blockHash: status.asInBlock.toHex(),
                    dispensedQuantity: data.dispensedQuantity?.toNumber?.(),
                    remaining: data.remaining?.toNumber?.(),
                  });
                } else {
                  resolve({ blockHash: status.asInBlock.toHex() });
                }
              }
            }
          )
          .catch(reject);
      });
    } catch (error) {
      console.error('Error submitting dispensing report:', error);
      throw error;
    }
  }
}

export default new PharmaProductService();