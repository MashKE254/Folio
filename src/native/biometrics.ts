import { invoke, isTauri } from '@tauri-apps/api/core'
import { Capacitor, registerPlugin } from '@capacitor/core'

interface BiometricPlugin {
  isBiometricAvailable(): Promise<{ available: boolean }>
  authenticateBiometric(opts: { reason: string }): Promise<{ verified: boolean; error?: string }>
}

const FolioNative = registerPlugin<BiometricPlugin>('FolioNative')

export function biometricLabel(): string {
  if (isTauri()) return 'Windows Hello'
  if (Capacitor.isNativePlatform()) return 'Fingerprint / Biometrics'
  return 'Device Biometrics'
}

export async function isBiometricSupported(): Promise<boolean> {
  try {
    if (isTauri()) return await invoke<boolean>('biometric_available')
    if (Capacitor.isNativePlatform()) {
      const { available } = await FolioNative.isBiometricAvailable()
      return Boolean(available)
    }
  } catch { /* ignore */ }
  return false
}

export async function verifyBiometric(reason = 'Unlock your locked notes'): Promise<boolean> {
  try {
    if (isTauri()) return await invoke<boolean>('biometric_verify', { reason })
    if (Capacitor.isNativePlatform()) {
      const { verified } = await FolioNative.authenticateBiometric({ reason })
      return Boolean(verified)
    }
  } catch { /* ignore */ }
  return false
}
