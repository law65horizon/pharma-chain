// ============================================
// IoT Simulation Service
// Simulates IoT sensors and gateway for pharmaceutical cold chain monitoring
// Using Polkadot API (PAPI) - Modern, non-deprecated API
// ============================================
// import { ChainDispatchError } from "@polkadot-api/descriptors"
import { WebSocketServer } from 'ws';
import { createClient, PolkadotClient, Binary, Enum, TypedApi, InvalidTxError, TransactionValidityError, } from 'polkadot-api';
import { getWsProvider, WsJsonRpcProvider } from 'polkadot-api/ws-provider/web';
import { sr25519CreateDerive } from '@polkadot-labs/hdkd';
import {
  sr25519,
  DEV_PHRASE,
  entropyToMiniSecret,
  mnemonicToEntropy,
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
import e from 'express';
import { error } from 'console';

// ============================================
// TYPES & INTERFACES
// ============================================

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
  devicePair: KeyringPair,
  accountSeed: string;
  batchIntervalMs: number;
  location: string;
  deviceSignature?: string
}

// ============================================
// CRYPTO UTILITIES
// ============================================

class CryptoUtils {
  /**
   * Generate a device signature using gateway's private key
   * Signs: publicKey + deviceId
   */
  static generateDeviceSignature(
    deviceId: string,
    devicePair: KeyringPair
  ): HexString {
    // const deviceIdBytes = new Uint8Array(32);
    // deviceIdBytes.set(stringToU8a(deviceId));

    const deviceIdBytes = stringToU8a(deviceId)

    const lengthCompact = [deviceIdBytes.length];
    if (deviceIdBytes.length >= 64) throw new Error("Device Id too long")
    
    const payload = new Uint8Array([...deviceIdBytes, ...devicePair.publicKey])

    const signature = devicePair.sign(payload)

    return u8aToHex(signature)
    // const sign = crypto.createSign('SHA256');
    // sign.update(dataToSign);
    // sign.end();
    
    // const signature = sign.sign(privateKey, 'hex');
    // return signature;
  }

  /**
   * Verify a device signature (for testing)
   */
  static verifyDeviceSignature(
    publicKey: string,
    deviceId: string,
    signature: string,
    pubKey: string
  ): boolean {
    const dataToVerify = `${publicKey}${deviceId}`;
    const verify = crypto.createVerify('SHA256');
    verify.update(dataToVerify);
    verify.end();
    
    return verify.verify(pubKey, signature, 'hex');
  }

  /**
   * Generate RSA key pair for gateway
   */
  static generateGatewayKeyPair(): KeyringPair {
  // static generateGatewayKeyPair(): { publicKey: string; privateKey: string } {
    // const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    //   modulusLength: 2048,
    //   publicKeyEncoding: {
    //     type: 'spki',
    //     format: 'pem',
    //   },
    //   privateKeyEncoding: {
    //     type: 'pkcs8',
    //     format: 'pem',
    //   },
    // });
    const keyring = new Keyring({type: 'ed25519'});

    return keyring.addFromUri('//Alice');
  }

  /**
   * Derive Sr25519 account from seed
   */
  static async deriveAccount(seed: string): Promise<any> {
    const entropy = mnemonicToEntropy(DEV_PHRASE)
    const miniSecret = entropyToMiniSecret(entropy)
    const derive = sr25519CreateDerive(miniSecret);
    const keyPair = derive(seed);
    console.log({keyPair})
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
  private client: PolkadotClient | null = null;
  private account: any | null = null;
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
      console.log('[Gateway] Initializing...', process.env.API_PORT);
      const uri = "mongodb+srv://michaelnana656_db_user:jv0xgwFAFVgB3z6o@cluster0.7nzzbma.mongodb.net/?appName=Cluster0";
      // const uri = process.env.MONGO_CONNECTION_STRING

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

      console.log('[Gateway] Account:', this.account.address);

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
    const deviceSignature = CryptoUtils.generateDeviceSignature(
      config.deviceId,
      this.config.devicePair,
    );
    this.config.deviceSignature = deviceSignature

    console.log({deviceSignature})
    const tx = this.api?.tx.IotMonitoring.register_device({
      device_id: Binary.fromBytes(stringToU8a(config.deviceId)),
      public_key: Binary.fromBytes(this.config.devicePair.publicKey),
      device_signature: Binary.fromHex(deviceSignature),
    })

    // const tx = this.api?.tx.IotMonitoring.register_device({
    //   device_id: Binary.fromHex("0x6465766963652d303031"),
    //   public_key: Binary.fromHex("0x1e8365906800eb2e64597389ed5ac11aab21f0dc10f17add25e4254c2328cb46"),
    //   device_signature: Binary.fromHex("0x9a9cb0881b76b3362b1fc29f3417d42faf5aa098a40d69679883fce092d46d3b5e141a606bb65941cd3596a648fd0221fc57101e57cb3fa9ac10cd13c33c3a03")
    // })

    const signer = getPolkadotSigner(this.account.publicKey, 'Sr25519', this.account.sign)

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
            this.attachSensor(config);
            return resolve();
          }

          // ❌ ERROR — inspect
          const err: any = event.dispatchError;

          const isAlreadyRegistered =
            err?.type === "Module" &&
            err?.value?.value?.type === "DeviceAlreadyRegistered";

          if (isAlreadyRegistered) {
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

    // Group readings by batch
    const readingsByBatch = new Map<number, SensorReading[]>();
    for (const reading of allReadings) {
      if (!readingsByBatch.has(reading.batchId)) {
        readingsByBatch.set(reading.batchId, []);
      }
      readingsByBatch.get(reading.batchId)!.push(reading);
    }

    // Send each batch
    for (const [batchId, readings] of readingsByBatch) {
      await this.sendBatchToBlockchain(batchId, readings);
    }
  }

  /**
   * Send a batch of readings to blockchain with device signature
   */
  // private async sendBatchToBlockchain(
  //   batchId: number,
  //   readings: SensorReading[]
  // ): Promise<void> {
  //   if (!this.client || !this.account) {
  //     throw new Error('Gateway not initialized');
  //   }

  //   // For each reading, generate device signature and send
  //   for (const reading of readings) {
  //     let attempts = 0;
  //     const maxAttempts = 3;
  //     try {
  //       // Generate device signature
  //       const deviceSignature = CryptoUtils.generateDeviceSignature(
  //         this.config.publicKey,
  //         reading.deviceId,
  //         this.config.privateKey
  //       );

  //       const signature: DeviceSignature = {
  //         publicKey: this.config.publicKey,
  //         deviceId: reading.deviceId,
  //         signature: deviceSignature,
  //       };

  //       console.log(`[Gateway] Device signature for ${reading.deviceId}:`, {
  //         publicKey: signature.publicKey.substring(0, 50) + '...',
  //         deviceId: signature.deviceId,
  //         signature: signature.signature.substring(0, 50) + '...',
  //       });

  //       // Send reading to blockchain
  //       await this.submitReading(reading);

  //       // Small delay between readings
  //       await new Promise(resolve => setTimeout(resolve, 1000));
  //     } catch (error) {
  //       console.error(`[Gateway] Error sending reading for batch ${batchId}:`, error);
  //     }
  //   }
  // }
  private async sendBatchToBlockchain(
    batchId: number,
    readings: SensorReading[]
  ): Promise<void> {
    if (!this.client || !this.account || !this.config.deviceSignature) {
      throw new Error('Gateway not initialized');
    }

    let attempts = 0;
    const maxAttempts = 3;

    while (attempts < maxAttempts) {
      try {
        // Submit
        await this.submitReadings(batchId, readings);

        // console.log(`[Gateway] Reading recorded: Batch ${reading.batchId}, ${reading.temperature.toFixed(1)}°C`);
        break; // success → exit retry loop

      } catch (error: any) {
        attempts++;
        console.error(`[Gateway] Attempt ${attempts} failed for reading:`, error.message || error);

        if (attempts >= maxAttempts) {
          console.error(`[Gateway] Failed to send reading after ${maxAttempts} attempts`);
        } else {
          // Wait longer on retry
          await new Promise(resolve => setTimeout(resolve, 3000 + attempts * 2000));
        }
      }
    }

    // Always wait between readings, even on success
    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  /**
   * Submit a single reading to the blockchain using PAPI
   */
  private async submitReadings(batchId: number, readings: SensorReading[]): Promise<void> {
    if (!this.client || !this.account || !this.api || !this.db) {
      throw new Error('Gateway not initialized');
    }

    // try {
    const deviceIdBytes: Binary = Binary.fromText(readings[0].deviceId)
    const merkleRootHex = computeMerkleRoot(readings);
    const merkleRoot: Binary = Binary.fromHex(merkleRootHex); // 32 bytes

    const tx = this.api.tx.IotMonitoring.submit_anchor({
      batch_id: BigInt(batchId),
      device_id: deviceIdBytes,
      compliance_flag: !readings.some(reading => reading.breached) ? Enum("Ok") : Enum("TempBreach"),
      merkle_root: merkleRoot,
      from_ts: BigInt(readings[0].timestamp.getTime()),
      to_ts: BigInt(readings[readings.length-1].timestamp.getTime()),
      storage_uri: deviceIdBytes,
      device_signature: Binary.fromText("so")
    });

    // Sign and submit
    const signer = getPolkadotSigner(
      this.account.publicKey,
      'Sr25519',
      // async (input) => this.account!.sign(input)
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
              `[Gateway] ✓ Reading recorded: Batch ${batchId}`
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

    // Generate gateway keys
    const devicePair = CryptoUtils.generateGatewayKeyPair();

    // console.log('\n[Service] Gateway RSA keys generated');
    // console.log('[Service] Public Key:', publicKey.substring(0, 100) + '...');

    // Create gateway
    const gatewayConfig: GatewayConfig = {
      devicePair, 
      accountSeed,
      batchIntervalMs: 40 * 1000, // 15 minutes
      // batchIntervalMs: 15 * 60 * 1000, // 15 minutes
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
      readingIntervalMs: 10 * 1000, // 5 minutes
      // readingIntervalMs: 1 * 60 * 1000, // 5 minutes
    };

    // try {
      await this.gateway.registerSensor(config);
      this.gateway.startSensor(deviceId);
    // } catch (error) {
      
    // }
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
  
      // Scenario 1: Normal batch
      await service.addSensor('sensor-001', 0, 2, 8, 8);
      // Scenario 2: Problematic batch
      await service.addSensor('sensor-003', 2, 2, 8, 20);
  
      // // Scenario 3: Another normal batch
      await service.addSensor('sensor-002', 3, 2, 8, 3);
      console.log('\n[Main] Sensors started. Monitoring batches...');
      console.log('[Main] Readings will be sent to blockchain every 15 minutes');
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

function startWebSocketServer(port: number = 3001) {
  if (wss) {
    console.log('[WebSocket] Server already running');
    return;
  }

  wss = new WebSocketServer({ port });
  console.log('[MQTT] WebSocket bridge running on ws://localhost:3001');

  wss.on('connection', (ws) => {
    console.log('[MQTT-WS] Client connected');
    const mqttWsClient = aedes.publish

    // ws.on('message', (data) => {
    //   try {
    //     const msg = JSON.parse(data.toString());
    //     if (msg.type === 'subscribe' && msg.batchId !== undefined) {
    //       ws.send(JSON.stringify({ type: 'subscribed', batchId: msg.batchId }));
    //       console.log(`[WebSocket] Client subscribed to batch ${msg.batchId}`);
    //     }
    //   } catch (e) {
    //     console.error('[WebSocket] Invalid message:', e);
    //   }
    // });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.command === 'subscribe' && msg.topic) {
          ws.send(JSON.stringify({ status: 'subscribed', topic: msg.topic }));
          console.log(`[WebSocket] Client subscribed to batch ${msg.batchId}`);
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
          if(clientWs.readyState === clientWs.OPEN) {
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