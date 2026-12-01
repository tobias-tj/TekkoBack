import { DeviceRole } from '../dto/devices/RegisterDeviceDto';
import { RegisterDeviceDTO } from '../dto/devices/RegisterDeviceDto';
import { UpdateDevicePreferencesDTO } from '../dto/devices/UpdateDevicePreferencesDto';

/**
 * Columnas booleanas permitidas en `dispositivos_fcm` para filtrar qué
 * dispositivos deben recibir cada tipo de notificación push.
 * Tiparlas con unión literal evita errores de tipeo e inyección SQL.
 */
export type DevicePreferenceColumn =
  | 'notify_tasks'
  | 'notify_activities'
  | 'notify_completions';

/**
 * Contrato del repositorio encargado de administrar la tabla `dispositivos_fcm`.
 */
export interface ManageDeviceRepo {
  /**
   * Inserta o actualiza (UPSERT por `parent_id + installation_id`) el token FCM,
   * rol y plataforma de un dispositivo, marcándolo como activo.
   */
  registerOrRefreshDevice(registerDevice: RegisterDeviceDTO): Promise<void>;

  /**
   * Actualiza el rol (`PARENT`, `CHILD`, `SHARED`) o las preferencias booleanas
   * de aviso para ese dispositivo. Devuelve `true` si existía la fila.
   */
  updatePreferences(
    updatePreference: UpdateDevicePreferencesDTO,
  ): Promise<boolean>;

  /**
   * Desactiva (`is_active = FALSE`) un dispositivo concreto (por ejemplo, al
   * cerrar sesión) usando su `parent_id` e `installation_id`.
   */
  deactivateDevice(parentId: number, installationId: string): Promise<boolean>;

  /**
   * Obtiene los `fcm_token` activos de una familia que coinciden con alguno de
   * los roles objetivo y tienen activada la preferencia solicitada.
   */
  getActiveTokensByTarget(
    parentId: number,
    roles: DeviceRole[],
    preferenceColumn: DevicePreferenceColumn,
    excludeInstallationId?: string,
  ): Promise<string[]>;

  /**
   * Marca `is_active = FALSE` a tokens que FCM reportó como expirados o
   * correspondientes a una app desinstalada.
   */
  deactivateInvalidTokens(tokens: string[]): Promise<void>;
}
