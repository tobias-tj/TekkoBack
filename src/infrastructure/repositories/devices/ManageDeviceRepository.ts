import { DeviceRole } from '../../../domain/interfaces/dto/devices/RegisterDeviceDto';
import { RegisterDeviceDTO } from '../../../domain/interfaces/dto/devices/RegisterDeviceDto';
import { UpdateDevicePreferencesDTO } from '../../../domain/interfaces/dto/devices/UpdateDevicePreferencesDto';
import {
  DevicePreferenceColumn,
  ManageDeviceRepo,
} from '../../../domain/interfaces/repositories/ManageDeviceRepo';
import { pool } from '../../database/dbConnection';
import { logger } from '../../logger';

/**
 * Mapa blanco de columnas booleanas permitidas en `dispositivos_fcm`.
 * Se usa para impedir cualquier interpolación insegura en SQL aunque alguien
 * modifique el código en el futuro.
 */
const ALLOWED_PREFERENCE_COLUMNS: Record<DevicePreferenceColumn, string> = {
  notify_tasks: 'notify_tasks',
  notify_activities: 'notify_activities',
  notify_completions: 'notify_completions',
};

/**
 * Repositorio PostgreSQL responsable de persistir, consultar y desactivar
 * dispositivos FCM en la tabla `dispositivos_fcm`.
 */
export class ManageDeviceRepository implements ManageDeviceRepo {
  /**
   * Registra un dispositivo nuevo o actualiza el existente (UPSERT).
   *
   * La clave única `uq_dispositivos_parent_installation (parent_id, installation_id)`
   * garantiza que un mismo teléfono/tablet no genere filas duplicadas cuando
   * Firebase rota su `fcm_token` o cuando el usuario vuelve a iniciar sesión.
   */
  async registerOrRefreshDevice(registerDevice: RegisterDeviceDTO): Promise<void> {
    const query = `
      INSERT INTO dispositivos_fcm (
        parent_id,
        children_id,
        installation_id,
        fcm_token,
        device_role,
        platform,
        device_label,
        is_active,
        last_seen_at,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, NOW(), NOW(), NOW())
      ON CONFLICT (parent_id, installation_id)
      DO UPDATE SET
        children_id = EXCLUDED.children_id,
        fcm_token = EXCLUDED.fcm_token,
        device_role = EXCLUDED.device_role,
        platform = EXCLUDED.platform,
        device_label = COALESCE(EXCLUDED.device_label, dispositivos_fcm.device_label),
        is_active = TRUE,
        last_seen_at = NOW(),
        updated_at = NOW();
    `;

    const values = [
      registerDevice.parentId,
      registerDevice.childrenId,
      registerDevice.installationId,
      registerDevice.fcmToken,
      registerDevice.deviceRole,
      registerDevice.platform,
      registerDevice.deviceLabel ?? null,
    ];

    try {
      await pool.query(query, values);
      logger.info(
        `Dispositivo registrado/actualizado para parentId=${registerDevice.parentId} role=${registerDevice.deviceRole} platform=${registerDevice.platform}`,
      );
    } catch (error) {
      logger.error('Error en ManageDeviceRepository.registerOrRefreshDevice:', error);
      throw error;
    }
  }

  /**
   * Actualiza parcialmente el rol o las preferencias de notificación del
   * dispositivo identificado por `(parent_id, installation_id)`.
   *
   * Usamos `COALESCE($3, columna)` para que los campos omitidos (`undefined`)
   * conserven su valor actual en PostgreSQL.
   */
  async updatePreferences(
    updatePreference: UpdateDevicePreferencesDTO,
  ): Promise<boolean> {
    const query = `
      UPDATE dispositivos_fcm
      SET
        device_role = COALESCE($3, device_role),
        notify_tasks = COALESCE($4, notify_tasks),
        notify_activities = COALESCE($5, notify_activities),
        notify_completions = COALESCE($6, notify_completions),
        last_seen_at = NOW(),
        updated_at = NOW()
      WHERE parent_id = $1
        AND installation_id = $2
      RETURNING device_id;
    `;

    const values = [
      updatePreference.parentId,
      updatePreference.installationId,
      updatePreference.deviceRole ?? null,
      updatePreference.notifyTasks ?? null,
      updatePreference.notifyActivities ?? null,
      updatePreference.notifyCompletions ?? null,
    ];

    try {
      const result = await pool.query(query, values);
      return (result.rowCount ?? 0) > 0;
    } catch (error) {
      logger.error('Error en ManageDeviceRepository.updatePreferences:', error);
      throw error;
    }
  }

  /**
   * Desactiva un dispositivo (`is_active = FALSE`) al cerrar sesión en ese
   * teléfono/tablet sin afectar los demás dispositivos activos de la familia.
   */
  async deactivateDevice(
    parentId: number,
    installationId: string,
  ): Promise<boolean> {
    const query = `
      UPDATE dispositivos_fcm
      SET
        is_active = FALSE,
        updated_at = NOW()
      WHERE parent_id = $1
        AND installation_id = $2
      RETURNING device_id;
    `;

    try {
      const result = await pool.query(query, [parentId, installationId]);
      logger.info(
        `Dispositivo desactivado parentId=${parentId} affected=${result.rowCount ?? 0}`,
      );
      return (result.rowCount ?? 0) > 0;
    } catch (error) {
      logger.error('Error en ManageDeviceRepository.deactivateDevice:', error);
      throw error;
    }
  }

  /**
   * Devuelve todos los `fcm_token` activos de una familia que cumplan:
   * - pertenecer a alguno de los `roles` destino (ej. `['CHILD', 'SHARED']`)
   * - tener en `TRUE` la columna de preferencia (`notify_activities`, etc.)
   * - opcionalmente excluir la `installation_id` origen para no auto-avisarse
   *   en un dispositivo que está realizando la acción (salvo que sea SHARED).
   */
  async getActiveTokensByTarget(
    parentId: number,
    roles: DeviceRole[],
    preferenceColumn: DevicePreferenceColumn,
    excludeInstallationId?: string,
  ): Promise<string[]> {
    const safeColumn = ALLOWED_PREFERENCE_COLUMNS[preferenceColumn];
    if (!safeColumn) {
      throw new Error(`Columna de preferencia inválida: ${preferenceColumn}`);
    }

    if (roles.length === 0) {
      return [];
    }

    let query = `
      SELECT DISTINCT fcm_token
      FROM dispositivos_fcm
      WHERE parent_id = $1
        AND is_active = TRUE
        AND device_role = ANY($2::text[])
        AND ${safeColumn} = TRUE
    `;

    const values: (number | string | string[])[] = [parentId, roles];

    if (excludeInstallationId && excludeInstallationId.trim().length > 0) {
      query += ` AND (installation_id <> $3 OR device_role = 'SHARED')`;
      values.push(excludeInstallationId.trim());
    }

    try {
      const result = await pool.query(query, values);
      return result.rows
        .map((row) => row.fcm_token as string)
        .filter((token) => typeof token === 'string' && token.length > 0);
    } catch (error) {
      logger.error(
        'Error en ManageDeviceRepository.getActiveTokensByTarget:',
        error,
      );
      throw error;
    }
  }

  /**
   * Limpia de forma automática los tokens que FCM reportó como expirados o
   * de apps desinstaladas para no reintentar envíos fallidos en el futuro.
   */
  async deactivateInvalidTokens(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;

    const query = `
      UPDATE dispositivos_fcm
      SET
        is_active = FALSE,
        updated_at = NOW()
      WHERE fcm_token = ANY($1::text[]);
    `;

    try {
      const result = await pool.query(query, [tokens]);
      logger.info(
        `Tokens FCM inválidos desactivados en BD: ${result.rowCount ?? 0}`,
      );
    } catch (error) {
      logger.error(
        'Error en ManageDeviceRepository.deactivateInvalidTokens:',
        error,
      );
      throw error;
    }
  }
}
