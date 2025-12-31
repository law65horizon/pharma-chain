import { blake2AsU8a } from '@polkadot/util-crypto';
import { u8aToHex, stringToU8a, numberToU8a } from '@polkadot/util';
import { SensorReading } from '.';
// Helper to encode fields in a consistent, deterministic order
function encodeReading(reading: SensorReading): Uint8Array {
  const parts: Uint8Array[] = [];

  // 1. deviceId: String → length-prefixed bytes (SCALE Vec<u8>)
  const deviceIdBytes = stringToU8a(reading.deviceId);
  const deviceIdLen = numberToU8a(deviceIdBytes.length, 32); // compact would be better, but simple LE u32 is fine
  parts.push(new Uint8Array(deviceIdLen.slice(0, 4))); // little-endian u32 (4 bytes)
  parts.push(deviceIdBytes);

  // 2. batchId: u64 → little-endian 8 bytes
  const batchIdBytes = new Uint8Array(8);
  new DataView(batchIdBytes.buffer).setBigUint64(0, BigInt(reading.batchId), true);
  parts.push(batchIdBytes);

  // 3. temperature: We store as i16 (tenths of degree, like 4.5°C → 45)
  const tempTenths = Math.round(reading.temperature * 10);
  const tempBytes = new Uint8Array(2);
  new DataView(tempBytes.buffer).setInt16(0, tempTenths, true); // little-endian
  parts.push(tempBytes);

  // 4. humidity: Option<u16> → 0 = None, 1 + value = Some(value in % * 10)
  if (reading.humidity === null) {
    parts.push(new Uint8Array([0]));
  } else {
    const humidityTenths = Math.round(reading.humidity * 10);
    const humBytes = new Uint8Array(3);
    humBytes[0] = 1; // Some
    new DataView(humBytes.buffer).setUint16(1, humidityTenths, true);
    parts.push(humBytes);
  }

  // 5. timestamp: u64 (milliseconds since epoch)
  const tsBytes = new Uint8Array(8);
  new DataView(tsBytes.buffer).setBigUint64(0, BigInt(reading.timestamp.getTime()), true);
  parts.push(tsBytes);

  // 6. location: String → length-prefixed
  const locationBytes = stringToU8a(reading.location);
  const locationLen = new Uint8Array(4);
  new DataView(locationLen.buffer).setUint32(0, locationBytes.length, true);
  parts.push(locationLen);
  parts.push(locationBytes);

  // Concatenate all parts
  return Uint8Array.from(parts.flatMap(p => Array.from(p)));
}

// Hash a single reading → leaf node
function hashReading(reading: SensorReading): Uint8Array {
  const encoded = encodeReading(reading);
  return blake2AsU8a(encoded, 256); // 32-byte hash
}

// Build Merkle tree and return root (handles empty or single-item arrays)
export function computeMerkleRoot(readings: SensorReading[]): string {
  if (readings.length === 0) {
    return '0x' + '00'.repeat(32); // all-zero root for empty tree
  }

  let leaves: Uint8Array[] = readings.map(hashReading);

  // Pad to power of 2 if needed (standard Merkle tree behavior)
  while (leaves.length > 1) {
    const parents: Uint8Array[] = [];

    for (let i = 0; i < leaves.length; i += 2) {
      const left = leaves[i];
      const right = i + 1 < leaves.length ? leaves[i + 1] : left; // duplicate last if odd

      const combined = new Uint8Array(64);
      combined.set(left, 0);
      combined.set(right, 32);

      parents.push(blake2AsU8a(combined, 256));
    }

    leaves = parents;
  }

  return u8aToHex(leaves[0]); // root as hex string (0x-prefixed)
}