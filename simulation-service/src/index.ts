// ============================================
// IoT Simulation Service
// Simulates IoT sensors and gateway for pharmaceutical cold chain monitoring
// Using Polkadot API (PAPI) - Modern, non-deprecated API
// ============================================
// import { ChainDispatchError } from "@polkadot-api/descriptors"
import 'dotenv/config';
import { WebSocketServer } from 'ws';
import { createClient, PolkadotClient, Binary, Enum, TypedApi, InvalidTxError, TransactionValidityError, } from 'polkadot-api';
import { getWsProvider, WsJsonRpcProvider } from 'polkadot-api/ws-provider/web';
import { sr25519CreateDerive } from '@polkadot-labs/hdkd';
import {
  sr25519,
  DEV_PHRASE,
  entropyToMiniSecret,
  mnemonicToEntropy,
  ss58Address,
} from "@polkadot-labs/hdkd-helpers"
// import { Sr25519Account } from 'polkadot-api/signer';
import { getPolkadotSigner, } from 'polkadot-api/signer';
import crypto from 'crypto';
import { withPolkadotSdkCompat } from 'polkadot-api/polkadot-sdk-compat';
import { Phamachain, phamachain, PhamachainDispatchError, PhamachainErrors } from '@polkadot-api/descriptors';
import { blake2AsU8a, cryptoWaitReady } from '@polkadot/util-crypto';
import Keyring from '@polkadot/keyring';
import { numberToU8a, stringToU8a, u8aToHex } from '@polkadot/util';
import { KeyringPair } from '@polkadot/keyring/types';
import { HexString } from '@polkadot/util/types';
import { computeMerkleRoot } from './merkle'
import { Db, MongoClient, ServerApiVersion } from 'mongodb';
import Aedes from 'aedes';
import { error } from 'console';
// ============================================
// TYPES & INTERFACES
// ============================================

// 1. Get the type of the 'derive' function
type DeriveFn = ReturnType<typeof sr25519CreateDerive>;

// 2. Get the return type of 'derive' itself
type KeyPairType = ReturnType<DeriveFn>;

interface SensorConfig {
  deviceId: string;
  batchId: number;
  normalTempMin: number;
  normalTempMax: number;
  breachProbability: number; // 0-100
  readingIntervalMs: number;
}

interface SensorReading {
  deviceId: string;
  batchId: number;
  temperature: number;
  humidity: number | null;
  timestamp: Date;
  location: string;
  breached: boolean;
}

interface BatchedReading {
  deviceId: string;
  batchId: number;
  temperature: number;
  humidity: number | null;
  timestamp: number;
  location: string;
}

interface DeviceSignature {
  publicKey: string;
  deviceId: string;
  signature: string;
}

interface GatewayConfig {
  accountSeed: string;
  batchIntervalMs: number;
  location: string;
}

// ============================================
// CRYPTO UTILITIES
// ============================================

class CryptoUtils {
  /**
   * Generate an ed25519 keypair for devices
   */
  static generateDeviceKeyPair(deviceId: string): KeyringPair {
    const secret = process.env.DEVICE_KEY_SECRET
    if (!secret) throw new Error('Device key secret not set')
    const seed = blake2AsU8a(stringToU8a(`${secret}:${deviceId}`))
    const keyring = new Keyring({type: 'ed25519'});
    return keyring.addFromSeed(seed);
  }

  
  /**
   * Derive Sr25519 account from custom mnemonic
   */
  static async deriveAccount(seed: string): Promise<KeyPairType> {
    const mnemonic = process.env.MNEMONIC
    // const address = process.env.ACCOUNT_ADDR
    console.log({mnemonic})
    if (!mnemonic) {
      throw error('No account mnemonic')
    }
    const entropy = mnemonicToEntropy(mnemonic)
    const miniSecret = entropyToMiniSecret(entropy)
    const derive = sr25519CreateDerive(miniSecret);
    const keyPair = derive('');
    // console.log({keyPair: ss58Address(keyPair.publicKey)})
    return keyPair;
  }
}

// ============================================
// SENSOR SIMULATOR
// ============================================

class SensorSimulator {
  private config: SensorConfig;
  private readings: SensorReading[] = [];
  private intervalHandle: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;
  private onBreach?: (reading: SensorReading) => void

  constructor(config: SensorConfig) {
    this.config = config;
  }

  public setOnBreach(callback: (reading: SensorReading) => void): void {
    this.onBreach = callback;
  }

  /**
   * Start generating sensor readings
   */
  start(): void {
    if (this.isRunning) {
      console.log(`[Sensor ${this.config.deviceId}] Already running`);
      return;
    }

    this.isRunning = true;
    console.log(`[Sensor ${this.config.deviceId}] Started for batch ${this.config.batchId}`);

    this.intervalHandle = setInterval(() => {
      this.generateReading();
    }, this.config.readingIntervalMs);
  }

  /**
   * Stop generating readings
   */
  stop(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
    this.isRunning = false;
    console.log(`[Sensor ${this.config.deviceId}] Stopped`);
  }

  /**
   * Generate a single sensor reading
   */
  private generateReading(): void {
    const shouldBreach = Math.random() * 100 < this.config.breachProbability;

    let temperature: number;

    if (shouldBreach) {
      // Generate temperature outside acceptable range
      const isHigh = Math.random() > 0.5;
      if (isHigh) {
        temperature = this.config.normalTempMax + (Math.random() * 5 + 2);
      } else {
        temperature = this.config.normalTempMin - (Math.random() * 4);
      }
    } else {
      // Generate normal temperature within range
      const range = this.config.normalTempMax - this.config.normalTempMin;
      temperature = this.config.normalTempMin + Math.random() * range;
      temperature += (Math.random() - 0.5) * 0.5;
    }

    temperature = Math.round(temperature * 10) / 10;
    const humidity = Math.round(40 + Math.random() * 30);

    const reading: SensorReading = {
      deviceId: this.config.deviceId,
      batchId: this.config.batchId,
      temperature,
      humidity,
      timestamp: new Date(),
      location: 'Simulated-Sensor',
      breached: shouldBreach,
    };

    this.readings.push(reading);

    console.log(
      `[Sensor ${this.config.deviceId}] Reading: ${temperature.toFixed(1)}°C, ${humidity}%`,
      shouldBreach ? '⚠️ BREACH' : '✓'
    );
    if (shouldBreach) {
      this.onBreach?.(reading)
    }

    publishReadingToBatch(reading)
  }

  /**
   * Get and clear accumulated readings
   */
  getAndClearReadings(): SensorReading[] {
    const readings = [...this.readings];
    this.readings = [];
    return readings;
  }

  /**
   * Get latest reading
   */
  getLatestReading(): SensorReading | null {
    return this.readings.length > 0 ? this.readings[this.readings.length - 1] : null;
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<SensorConfig>): void {
    this.config = { ...this.config, ...config };
    console.log(`[Sensor ${this.config.deviceId}] Config updated`);
  }

  isActive(): boolean {
    return this.isRunning;
  }
}

// ============================================
// GATEWAY
// ============================================

class Gateway {
  private config: GatewayConfig;
  private sensors: Map<string, SensorSimulator> = new Map();
  private deviceKeypairs: Map<string, KeyringPair> = new Map();
  private client: PolkadotClient | null = null;
  private account: KeyPairType | null = null;
  private batchInterval: NodeJS.Timeout | null = null;
  private isConnected: boolean = false;
  private wsProvider: WsJsonRpcProvider | null = null;
  private api: TypedApi<Phamachain> | null = null;
  private mongodbClient: MongoClient | null = null;
  private db: Db | null = null;

  constructor(config: GatewayConfig) {
    this.config = config;
  }

  /**
   * Initialize gateway - connect to blockchain and setup account
   */
  async initialize(wsUrl: string = 'ws://127.0.0.1:9944'): Promise<void> {
    try {
      console.log('[Gateway] Initializing...');
      const uri = process.env.MONGO_CONNECTION_STRING;
      if (!uri) {
        throw new Error(
          '[Gateway] MONGO_CONNECTION_STRING is not set. Configure it in your environment / .env file (never hardcode credentials in source).'
        );
      }

      this.mongodbClient = new MongoClient(uri, {
        serverApi: {
          version: ServerApiVersion.v1,
          strict: true,
          deprecationErrors: true
        }
      })
      await this.mongodbClient.connect();
      this.db = this.mongodbClient.db("coldchain")
      console.log("Pinged your deployment. You successfully connected to MongoDB!");
      // Create WebSocket provider
      this.wsProvider = getWsProvider(wsUrl);

      // Create client
      // this.client = createClient(this.wsProvider);
      this.client = createClient(withPolkadotSdkCompat(getWsProvider(wsUrl)))
      this.api = this.client.getTypedApi(phamachain);
      

      console.log('[Gateway] Connected to blockchain', this.config.accountSeed);

      // Setup account from seed
      this.account = await CryptoUtils.deriveAccount(this.config.accountSeed);

      console.log('[Gateway] Account:', !!(this.account));

      this.isConnected = true;

      // Start batch sending interval
      this.startBatchInterval();

      console.log('[Gateway] Initialized successfully');
    } catch (error) {
      console.error('[Gateway] Initialization failed:', error);
      throw error;
    }
  }

  /**
   * Register a new sensor
   */
  async registerSensor(config: SensorConfig): Promise<void> {
    if (!this.api) {
      throw new Error('Gateway not initialized');
    }
    if (this.sensors.has(config.deviceId)) {
      console.warn(`[Gateway] Sensor ${config.deviceId} already registered`);
      return;
    }

    const devicePair = CryptoUtils.generateDeviceKeyPair(config.deviceId);
    const public_key = devicePair.publicKey;
    const device_id_bytes = stringToU8a(config.deviceId);
    const id_len = new Uint8Array([device_id_bytes.length]);
    const payload = new Uint8Array([...id_len, ...device_id_bytes, ...public_key]);
    const signature = devicePair.sign(payload);

    const tx = this.api?.tx.IotMonitoring.register_device({
      device_id: Binary.fromBytes(device_id_bytes),
      public_key: Binary.fromBytes(public_key),
      device_signature: Binary.fromBytes(signature),
    })

    const signer = getPolkadotSigner(this.account!.publicKey, 'Sr25519', this.account!.sign)

    return new Promise<void>((resolve, reject) => {
      const sub = tx.signSubmitAndWatch(signer).subscribe({
        next: (event) => {
          if (
            event.type !== "finalized" &&
            !(event.type === "txBestBlocksState" && event.found)
          ) {
            return;
          }

          sub.unsubscribe();

          // ✅ SUCCESS
          if (event.ok) {
            this.deviceKeypairs.set(config.deviceId, devicePair);
            this.attachSensor(config);
            return resolve();
          }

          // ❌ ERROR — inspect
          const err: any = event.dispatchError;

          const isAlreadyRegistered =
            err?.type === "Module" &&
            err?.value?.value?.type === "DeviceAlreadyRegistered";

          if (isAlreadyRegistered) {
            this.deviceKeypairs.set(config.deviceId, devicePair);
            this.attachSensor(config);
            return resolve();
          }

          reject(err);
        },

        error: (e) => {
          sub.unsubscribe();
          reject(e);
        },
      });
    });
  }

  private attachSensor(config: SensorConfig) {
    const sensor = new SensorSimulator(config);

    sensor.setOnBreach(async (reading: SensorReading) => {
      console.log(
        `[Gateway] ⚠️ TEMPERATURE BREACH DETECTED!`,
        reading.temperature,
        reading.humidity,
        `Device: ${reading.deviceId}`,
      );
    });

    this.sensors.set(config.deviceId, sensor);

    console.log(
        `[Gateway] Registered sensor ${config.deviceId} for batch ${config.batchId}`,
    );
  }


  /**
   * Start a sensor
   */
  startSensor(deviceId: string): void {
    const sensor = this.sensors.get(deviceId);
    if (!sensor) {
      console.error(`[Gateway] Sensor ${deviceId} not found`);
      return;
    }

    sensor.start();
  }

  /**
   * Stop a sensor
   */
  stopSensor(deviceId: string): void {
    const sensor = this.sensors.get(deviceId);
    if (!sensor) {
      console.error(`[Gateway] Sensor ${deviceId} not found`);
      return;
    }

    sensor.stop();
  }

  /**
   * Start all sensors
   */
  startAllSensors(): void {
    console.log('[Gateway] Starting all sensors...');
    for (const [deviceId, sensor] of this.sensors) {
      sensor.start();
    }
  }

  /**
   * Stop all sensors
   */
  stopAllSensors(): void {
    console.log('[Gateway] Stopping all sensors...');
    for (const [deviceId, sensor] of this.sensors) {
      sensor.stop();
    }
  }

  /**
   * Start the batch sending interval
   */
  private startBatchInterval(): void {
    if (this.batchInterval) {
      clearInterval(this.batchInterval);
    }

    this.batchInterval = setInterval(() => {
      this.sendBatchedReadings();
    }, this.config.batchIntervalMs);

    console.log(
      `[Gateway] Batch interval started (${this.config.batchIntervalMs / 1000}s)`
    );
  }

  /**
   * Collect readings from all sensors and send to blockchain
   */
  private async sendBatchedReadings(): Promise<void> {
    if (!this.isConnected || !this.client || !this.account) {
      console.warn('[Gateway] Not connected, skipping batch send');
      return;
    }

    // Collect readings from all active sensors
    const allReadings: SensorReading[] = [];

    for (const [deviceId, sensor] of this.sensors) {
      if (sensor.isActive()) {
        const readings = sensor.getAndClearReadings();
        allReadings.push(...readings);
      }
    }

    if (allReadings.length === 0) {
      console.log('[Gateway] No readings to send');
      return;
    }

    console.log(`[Gateway] Sending ${allReadings.length} readings to blockchain...`);

    // Group readings by batch then by device
    const readingsByBatchAndDevice = new Map<number, Map<string, SensorReading[]>>();

    for (const reading of allReadings) {
      let batchMap = readingsByBatchAndDevice.get(reading.batchId);
      if (!batchMap) {
        batchMap = new Map();
        readingsByBatchAndDevice.set(reading.batchId, batchMap);
      }
      let deviceReadings = batchMap.get(reading.deviceId);
      if (!deviceReadings) {
        deviceReadings = [];
        batchMap.set(reading.deviceId, deviceReadings);
      }
      deviceReadings.push(reading);
    }

    // Send each device-batch
    for (const [batchId, deviceMap] of readingsByBatchAndDevice) {
      for (const [deviceId, readings] of deviceMap) {
        if (readings.length > 0) {
          await this.sendDeviceBatchToBlockchain(batchId, deviceId, readings);
        }
      }
    }
  }

  /**
   * Send a batch of readings for a specific device and batch to blockchain
   */
  private async sendDeviceBatchToBlockchain(
    batchId: number,
    deviceId: string,
    readings: SensorReading[]
  ): Promise<void> {
    if (!this.client || !this.account || !this.deviceKeypairs.has(deviceId)) {
      console.log(this.client, this.account, this.deviceKeypairs, deviceId)
      throw new Error('Gateway not initialized or device key missing');
    }

    let attempts = 0;
    const maxAttempts = 1;

    while (attempts < maxAttempts) {
      try {
        // Submit
        await this.submitReadings(batchId, deviceId, readings);

        // console.log(`[Gateway] Reading recorded: Batch ${reading.batchId}, ${reading.temperature.toFixed(1)}°C`);
        break; // success → exit retry loop

      } catch (error: any) {
        attempts++;
        console.error(`[Gateway] Attempt ${attempts} failed for device ${deviceId} batch ${batchId}:`, error.message || error);

        if (attempts >= maxAttempts) {
          console.error(`[Gateway] Failed to send after ${maxAttempts} attempts`);
        } else {
          // Wait longer on retry
          await new Promise(resolve => setTimeout(resolve, 3000 + attempts * 2000));
        }
      }
    }

    // Always wait between submissions
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  private convertReadings(batchId: number, deviceId: string, readings: SensorReading[]): {
    device_id_bytes: Uint8Array<ArrayBufferLike>,
    merkleRootHex: string,
    merkle_root: Binary,
    from_ts: bigint
    to_ts: bigint
    compliance_flag: any,
    storage_uri: Binary
  } {
    const device_id_bytes = stringToU8a(deviceId);
    const merkleRootHex = computeMerkleRoot(readings);
    const merkle_root = Binary.fromHex(merkleRootHex); // 32 bytes
    const from_ts = BigInt(Math.floor(readings[0].timestamp.getTime() / 1000));
    const to_ts = BigInt(Math.floor(readings[readings.length - 1].timestamp.getTime() / 1000));
    const compliance_flag = !readings.some(reading => reading.breached) ? Enum("Ok") : Enum("TempBreach");
    const storage_uri = Binary.fromText(`sim_${batchId}_${deviceId}`); // Placeholder, in prod use IPFS CID or similar

    return {device_id_bytes, merkleRootHex, merkle_root, from_ts, to_ts, compliance_flag, storage_uri}
  }

  /**
   * Submit readings to the blockchain using PAPI
   */
  private async submitReadings(batchId: number, deviceId: string, readings: SensorReading[]): Promise<void> {
    if (!this.client || !this.account || !this.api || !this.db) {
      throw new Error('Gateway not initialized');
    }

    readings.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    const {device_id_bytes, merkleRootHex, merkle_root, from_ts, to_ts, compliance_flag, storage_uri } = this.convertReadings(batchId, deviceId, readings)

    // Compute payload matching pallet
    let payload = new Uint8Array();

    const batch_bytes = new Uint8Array(8);
    new DataView(batch_bytes.buffer).setBigUint64(0, BigInt(batchId), true);
    payload = Uint8Array.from([...payload, ...batch_bytes]);

    payload = Uint8Array.from([...payload, ...device_id_bytes]);

    // let flag_byte = 0; // Ok
    // if (compliance_flag.type === 'TempBreach') flag_byte = 1;
    // Add other flags as needed
    // this.client.reg
    const flag_encoded = compliance_flag.type === "Ok" ? 0 : 1
    payload = Uint8Array.from([...payload, flag_encoded]);

    const merkle_bytes = merkle_root.asBytes();
    payload = Uint8Array.from([...payload, ...merkle_bytes]);

    const from_bytes = new Uint8Array(8);
    new DataView(from_bytes.buffer).setBigUint64(0, from_ts, true);
    payload = Uint8Array.from([...payload, ...from_bytes]);

    const to_bytes = new Uint8Array(8);
    new DataView(to_bytes.buffer).setBigUint64(0, to_ts, true);
    payload = Uint8Array.from([...payload, ...to_bytes]);

    const uri_bytes = storage_uri.asBytes();
    const uri_len = new Uint8Array(4);
    new DataView(uri_len.buffer).setUint32(0, uri_bytes.length, true);
    payload = Uint8Array.from([...payload, ...uri_len, ...uri_bytes]);

    // Sign with device key
    const device_pair = this.deviceKeypairs.get(deviceId)!;
    const sig = device_pair.sign(payload);

    const tx = this.api.tx.IotMonitoring.submit_anchor({
      batch_id: BigInt(batchId),
      device_id: Binary.fromBytes(device_id_bytes),
      compliance_flag,
      merkle_root,
      from_ts,
      to_ts,
      storage_uri: storage_uri,
      device_signature: Binary.fromBytes(sig)
    });

    // Sign and submit (gateway signs the tx)
    const signer = getPolkadotSigner(
      this.account.publicKey,
      'Sr25519',
      this.account.sign
    );
    return new Promise<void>((resolve, reject) => {
      const sub = tx.signSubmitAndWatch(signer).subscribe({
        next: async (event) => {
          if (
            event.type !== "finalized" && 
            !(event.type === "txBestBlocksState" && event.found)
          ) {
            return
          }

          sub.unsubscribe();

          if (event.ok) {
            console.log(
              `[Gateway] ✓ Anchor submitted: Batch ${batchId}, Device ${deviceId}`
            );
            const send = await this.db?.collection('temperature-readings').insertMany(readings)
            console.log(send?.acknowledged)
            resolve()
          }
          const err = event.dispatchError

          reject(err)
        }, 
        error: (e) => {
          sub.unsubscribe()
          reject(e)
        }
      })
    })
  }

  /**
   * Get status of all sensors
   */
  getStatus(): {
    connected: boolean;
    sensors: {
      deviceId: string;
      batchId: number;
      active: boolean;
      latestReading: SensorReading | null;
    }[];
  } {
    const sensors = Array.from(this.sensors.entries()).map(([deviceId, sensor]) => ({
      deviceId,
      batchId: sensor['config'].batchId,
      active: sensor.isActive(),
      latestReading: sensor.getLatestReading(),
    }));

    return {
      connected: this.isConnected,
      sensors,
    };
  } 

  /**
   * Shutdown gateway
   */
  async shutdown(): Promise<void> {
    console.log('[Gateway] Shutting down...');

    // Stop all sensors
    this.stopAllSensors();

    // Clear batch interval
    if (this.batchInterval) {
      clearInterval(this.batchInterval);
      this.batchInterval = null;
    }

    // Disconnect from blockchain
    if (this.client) {
      await this.client.destroy();
      this.client = null;
    }

    //close monogo db connection
    await this.mongodbClient?.close()

    // if (this.wsProvider) {
    //   this.wsProvider.disconnect();
    //   this.wsProvider = null;
    // }

    this.isConnected = false;
    console.log('[Gateway] Shutdown complete');
  }
}

// ============================================
// SIMULATION SERVICE
// ============================================

class SimulationService {
  private gateway: Gateway | null = null;

  /**
   * Initialize the simulation service
   */
  async initialize(
    wsUrl: string = 'ws://127.0.0.1:9944',
    accountSeed: string = '//Alice'
  ): Promise<void> {
    console.log('='.repeat(60));
    console.log('IoT SIMULATION SERVICE (PAPI)');
    console.log('='.repeat(60));

    // Create gateway
    const gatewayConfig: GatewayConfig = {
      accountSeed,
      batchIntervalMs: 40 * 1000, // 40s for sim, 15 * 60 * 1000 in prod
      location: 'Gateway-Warehouse-A',
    };

    this.gateway = new Gateway(gatewayConfig);
    await this.gateway.initialize(wsUrl);

    console.log('\n[Service] Simulation service initialized');
  }

  /**
   * Add a sensor for monitoring a batch
   */
  async addSensor(
    deviceId: string,
    batchId: number,
    tempMin: number = 2,
    tempMax: number = 8,
    breachProbability: number = 8
  ): Promise<void> {
    if (!this.gateway) {
      throw new Error('Gateway not initialized');
    }

    const config: SensorConfig = {
      deviceId,
      batchId,
      normalTempMin: tempMin,
      normalTempMax: tempMax,
      breachProbability,
      readingIntervalMs: 10 * 1000, // 10s for sim
    };

    await this.gateway.registerSensor(config);
    this.gateway.startSensor(deviceId);
  }

  /**
   * Start monitoring a batch
   */
  async startMonitoring(batchId: number, deviceId?: string): Promise<void> {
    if (!this.gateway) {
      throw new Error('Gateway not initialized');
    }

    const id = deviceId || `sensor-${batchId}`;
    await this.addSensor(id, batchId);
  }

  /**
   * Stop monitoring a batch
   */
  stopMonitoring(deviceId: string): void {
    if (!this.gateway) {
      throw new Error('Gateway not initialized');
    }

    this.gateway.stopSensor(deviceId);
  }

  /**
   * Get service status
   */
  getStatus() {
    if (!this.gateway) {
      return { 
        initialized: false,
        connected: false,
        sensors: []
      };
    }

    return {
      initialized: true,
      ...this.gateway.getStatus(),
    };
  }

  /**
   * Shutdown service
   */
  async shutdown(): Promise<void> {
    if (this.gateway) {
      await this.gateway.shutdown();
      this.gateway = null;
    }
  }
}

// ============================================
// EXAMPLE USAGE / MAIN
// ============================================

async function main() {
  const service = new SimulationService();

  try {
    await cryptoWaitReady()
    // Initialize service
    await service.initialize('ws://127.0.0.1:9944', '//Alice');

    try {
      console.log('\n[Main] Adding sensors for demo...\n');
  
      // Scenario 1: Normal batch with two devices
      await service.addSensor('sensor-0014', 1, 2, 8, 5); // Same batch, different device
      // Scenario 2: Problematic batch
      // await service.addSensor('sensor-003', 2, 2, 8, 20);
  
      // // Scenario 3: Another normal batch
      // await service.addSensor('sensor-002', 3, 2, 8, 3);
      console.log('\n[Main] Sensors started. Monitoring batches...');
      console.log('[Main] Readings will be sent to blockchain every 40s');
      console.log('[Main] Press Ctrl+C to stop\n');
    } catch (error: any) {
      if (error.value.type === 'IotMonitoring') {
        console.log("Inner catch logged the error:", error)
      } else throw error
    }

    startWebSocketServer(parseInt(process.env.API_PORT || '3001'))

    // Display status every minute
    setInterval(() => {
      const status = service.getStatus();
      console.log('\n' + '='.repeat(60));
      console.log('SIMULATION STATUS');
      console.log('='.repeat(60));
      console.log(`Connected: ${status.connected ? '✓' : '✗'}`);
      console.log(`Active Sensors: ${status.sensors?.filter(s => s.active).length || 0}`);
      
      if (status.sensors) {
        for (const sensor of status.sensors) {
          const latest = sensor.latestReading;
          console.log(
            `\n${sensor.deviceId}: ${sensor.active ? 'ACTIVE' : 'STOPPED'}`
          );
          console.log(`  Batch: ${sensor.batchId}`);
          if (latest) {
            console.log(
              `  Latest: ${latest.temperature.toFixed(1)}°C at ${latest.timestamp.toLocaleTimeString()}`
            );
          }
        }
      }
      console.log('='.repeat(60) + '\n');
    }, 60 * 1000);

    // Handle graceful shutdown
    process.on('SIGINT', async () => {
      console.log('\n\n[Main] Shutting down...');
      await service.shutdown();
      process.exit(0);
    });
  } catch (error) {
    console.error('[Main] Error:', error);
    await service.shutdown();
    process.exit(1);
  }
}

// Run if this is the main module
if (require.main === module) {
  main();
}

const aedes = new Aedes({
  authenticate: (client, username, password, callback) => {
    callback(null, true)
  },
  authorizeSubscribe: (client, subscribe, callback) => {
    callback(null,)
  }
})

let wss: WebSocketServer | null = null;

const clientSubscriptions = new Map<any, Set<string>>();

// Bearer tokens allowed to connect to the live sensor WebSocket feed.
// Loaded from STREAM_AUTH_TOKENS (comma-separated) - see .env.example.
// NOTE: this is a shared-secret stand-in appropriate for a demo/MVP. It
// authenticates "a legitimate frontend client" but does not scope access
// per-org the way the handoff doc's bearer-token design implies (custodian
// vs. regulator feeds). Wiring per-org tokens requires an issuing endpoint
// tied to the org's on-chain identity, which is out of scope for this pass.
const STREAM_AUTH_TOKENS = new Set(
  (process.env.STREAM_AUTH_TOKENS || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
);

if (STREAM_AUTH_TOKENS.size === 0) {
  console.warn(
    '[WebSocket] STREAM_AUTH_TOKENS is not set - the live sensor feed will reject all connections. ' +
    'Set STREAM_AUTH_TOKENS in your .env to allow frontend clients to connect.'
  );
}

function startWebSocketServer(port: number = 3001) {
  if (wss) {
    console.log('[WebSocket] Server already running');
    return;
  }

  wss = new WebSocketServer({
    port,
    verifyClient: (info, callback) => {
      try {
        const url = new URL(info.req.url || '', 'http://localhost');
        const token = url.searchParams.get('token');
        if (token && STREAM_AUTH_TOKENS.has(token)) {
          callback(true);
        } else {
          console.warn('[WebSocket] Rejected connection: missing/invalid token');
          callback(false, 401, 'Unauthorized');
        }
      } catch (e) {
        callback(false, 400, 'Bad Request');
      }
    },
  });
  console.log('[MQTT] WebSocket bridge running on ws://localhost:3001 (token required)');

  wss.on('connection', (ws) => {
    console.log('[MQTT-WS] Client connected');
    // const mqttWsClient = aedes.publish
    clientSubscriptions.set(ws, new Set<string>());

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        const subscriptions = clientSubscriptions.get(ws)
        if (msg.command === 'subscribe' && msg.topic && subscriptions) {
          subscriptions.add(msg.topic)
          ws.send(JSON.stringify({ status: 'subscribed', topic: msg.topic }));
          console.log(`[WebSocket] Client subscribed to batch ${msg.batchId}`);
        } else if (msg.command === 'unsubscribe' && msg.topic && subscriptions) {
          subscriptions.delete(msg.topic)
          ws.send(JSON.stringify({status: "unsubscribe", topic: msg.topic}))
          console.log(`[WebSocket] Client unsubscribed from ${msg.topic}`);
        }
      } catch (e) {
        console.error('[WebSocket] Invalid message:', e);
      }
    });

    ws.on('close', () => {
      console.log('[WebSocket] Client disconnected');
    });

    aedes.on('publish', (packet, client) => {
      if(packet.topic.startsWith('coldchain/batch/')) {
        wss?.clients.forEach((clientWs) => {
          const subscriptions = clientSubscriptions.get(clientWs)
          if(clientWs.readyState === clientWs.OPEN && subscriptions?.has(packet.topic)) {
            clientWs.send(JSON.stringify({
              topic: packet.topic,
              payload: packet.payload.toString()
            }))
          }
        })
      }
    })
    
  });
}

// Broadcast new reading to all connected clients
// Replace the old broadcastReading function with this:
function publishReadingToBatch(reading: SensorReading) {
  const topic = `coldchain/batch/${reading.batchId}`;

  const payload = JSON.stringify({
    type: 'reading',
    reading: {
      deviceId: reading.deviceId,
      batchId: reading.batchId,
      temperature: reading.temperature,
      humidity: reading.humidity,
      timestamp: reading.timestamp.getTime(),
      location: reading.location,
      breached: reading.breached,
    },
    timestamp: Date.now(),
  });

  aedes.publish(
    {
      topic, 
      payload: Buffer.from(payload),
      qos: 1,
      retain: false,
      cmd: 'publish',
      dup: false
    }, 
      (err) => {
        if (err) {
        console.error(`[MQTT] Failed to publish to ${topic}:`, err);
      } else {
        console.log(`[MQTT] Published reading for batch ${reading.batchId} → ${topic}`);
      }
    }
  )
}

// ============================================
// EXPORTS
// ============================================

export {
  SimulationService,
  Gateway,
  SensorSimulator,
  CryptoUtils,
  type SensorConfig,
  type SensorReading,
  type DeviceSignature,
  type GatewayConfig,
};