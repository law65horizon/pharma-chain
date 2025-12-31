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
                  const productEvent = events.find(
                    ({ event }) =>
                      event.section === 'pharmaProduct' &&
                      event.method === 'ProductRegistered'
                  );

                  if (productEvent) {
                    const [productId]: any = productEvent.event.data;
                    resolve({
                      blockHash: status.asFinalized.toHex(),
                      productId: productId.toNumber(),
                    });
                  } else {
                    resolve({
                      blockHash: status.asFinalized.toHex(),
                      productId: -1,
                    });
                  }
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

  // async createBatch(
  //   account: InjectedAccountWithMeta,
  //   params: CreateBatchFormData
  // ): Promise<BatchResult> {
  //   try {
  //     const api = blockchainService.getApi();
  //     const { productId, manufacturingDate, expirationDate, quantity, manufacturingFacility } = params;

  //     // CRITICAL FIX: Get the injector from the account's address
  //     const injector = await web3FromAddress(account.address);

  //     return new Promise((resolve, reject) => {
  //       api.tx.pharmaProduct
  //         .createBatch(
  //           productId,
  //           manufacturingDate,
  //           expirationDate,
  //           quantity,
  //           manufacturingFacility
  //         )
  //         .signAndSend(
  //           account.address,
  //           { signer: injector.signer }, // CRITICAL: Pass the signer explicitly
  //           ({ status, events, dispatchError }) => {
  //             if (status.isInBlock) {
  //               console.log(`Transaction included at blockHash ${status.asInBlock}`);
  //             }

  //             if (status.isFinalized) {
  //               console.log(`Transaction finalized at blockHash ${status.asFinalized}`);
                
  //               if (dispatchError) {
  //                 if (dispatchError.isModule) {
  //                   const decoded = api.registry.findMetaError(dispatchError.asModule);
  //                   const { docs, name, section } = decoded;
  //                   reject(new Error(`${section}.${name}: ${docs.join(' ')}`));
  //                 } else {
  //                   reject(new Error(dispatchError.toString()));
  //                 }
  //               } else {
  //                 const batchEvent = events.find(
  //                   ({ event }) =>
  //                     event.section === 'pharmaProduct' &&
  //                     event.method === 'BatchCreated'
  //                 );

  //                 if (batchEvent) {
  //                   const [batchId]: any = batchEvent.event.data;
  //                   resolve({
  //                     blockHash: status.asFinalized.toHex(),
  //                     batchId: batchId.toNumber(),
  //                   });
  //                 } else {
  //                   resolve({
  //                     blockHash: status.asFinalized.toHex(),
  //                     batchId: -1,
  //                   });
  //                 }
  //               }
  //             }
  //           }
  //         )
  //         .catch(reject);
  //     });
  //   } catch (error) {
  //     console.error('Error creating batch:', error);
  //     throw error;
  //   }
  // }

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
      console.error('Error updating batch status:', error);
      throw error;
    }
  }
}

export default new PharmaProductService();