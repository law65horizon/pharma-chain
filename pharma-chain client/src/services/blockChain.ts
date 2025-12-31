// ============================================
// src/services/blockchain.ts
// ============================================

import { ApiPromise, WsProvider } from '@polkadot/api';

class BlockchainService {
  private api: ApiPromise | null = null;
  private provider: WsProvider | null = null;
  private isConnecting: boolean = false;

  async connect(wsUrl: string = 'ws://127.0.0.1:9944'): Promise<ApiPromise> {
    if (this.isConnecting) {
      throw new Error('Connection already in progress');
    }

    if (this.api && this.api.isConnected) {
      console.log('Already connected');
      return this.api;
    }

    this.isConnecting = true;

    try {
      console.log('Connecting to blockchain...');
      this.provider = new WsProvider(wsUrl);
      this.api = await ApiPromise.create({ provider: this.provider });
      
      await this.api.isReady;
      
      console.log('Connected to blockchain');
      console.log('Genesis hash:', this.api.genesisHash.toHex());
      console.log('Runtime version:', this.api.runtimeVersion.specVersion.toNumber());
      
      this.isConnecting = false;
      return this.api;
    } catch (error) {
      this.isConnecting = false;
      console.error('Failed to connect to blockchain:', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.provider) {
      await this.provider.disconnect();
      this.api = null;
      this.provider = null;
      console.log('Disconnected from blockchain');
    }
  }

  getApi(): ApiPromise {
    if (!this.api || !this.api.isConnected) {
      throw new Error('Blockchain not connected. Call connect() first.');
    }
    return this.api;
  }

  isConnected(): boolean {
    return this.api !== null && this.api.isConnected;
  }

  async subscribeNewHeads(callback: (header: any) => void): Promise<() => void> {
    const api = this.getApi();
    return await api.rpc.chain.subscribeNewHeads(callback);
  }

  async getCurrentBlock(): Promise<number> {
    const api = this.getApi();
    const header = await api.rpc.chain.getHeader();
    return header.number.toNumber();
  }
}

export default new BlockchainService();
