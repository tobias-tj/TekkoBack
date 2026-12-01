import { DeviceRole } from '../../domain/interfaces/dto/devices/RegisterDeviceDto';
import {
  DevicePreferenceColumn,
  ManageDeviceRepo,
} from '../../domain/interfaces/repositories/ManageDeviceRepo';
import { FirebasePushService } from '../../infrastructure/firebase/FirebasePushService';
import { logger } from '../../infrastructure/logger';

export interface NotifyFamilyInput {
  parentId: number;
  roles: DeviceRole[];
  preferenceColumn: DevicePreferenceColumn;
  title: string;
  body: string;
  data?: {
    route?: string;
    type?: string;
    eventId?: string;
  };
  excludeInstallationId?: string;
}

/**
 * Caso de uso reutilizable para enviar notificaciones push entre dispositivos
 * de la misma familia (por ejemplo, de papá/mamá hacia la tablet del niño, o
 * del niño hacia el celular de sus padres) y limpiar tokens caducados.
 */
export class NotifyFamilyDevices {
  constructor(private readonly manageDeviceRepo: ManageDeviceRepo) {}

  async execute(input: NotifyFamilyInput): Promise<void> {
    try {
      const tokens = await this.manageDeviceRepo.getActiveTokensByTarget(
        input.parentId,
        input.roles,
        input.preferenceColumn,
        input.excludeInstallationId,
      );

      if (tokens.length === 0) {
        logger.info(
          `Sin dispositivos destino activos para parentId=${input.parentId} pref=${input.preferenceColumn}`,
        );
        return;
      }

      const result = await FirebasePushService.sendToTokens({
        tokens,
        title: input.title,
        body: input.body,
        data: input.data,
      });

      // Si Firebase indicó que algún token ya no es válido (desinstalado/expirado),
      // lo marcamos como inactivo en PostgreSQL automáticamente.
      if (result.invalidTokens.length > 0) {
        await this.manageDeviceRepo.deactivateInvalidTokens(
          result.invalidTokens,
        );
      }
    } catch (error) {
      // Se captura aquí para que un fallo momentáneo de FCM nunca aborte
      // la operación principal (crear actividad, completar tarea, etc.).
      logger.error('Error en NotifyFamilyDevices.execute:', error);
    }
  }
}
