import { UpdateDevicePreferencesDTO } from '../../domain/interfaces/dto/devices/UpdateDevicePreferencesDto';
import { ManageDeviceRepo } from '../../domain/interfaces/repositories/ManageDeviceRepo';

/**
 * Caso de uso: cambiar el rol del dispositivo (`PARENT` / `CHILD` / `SHARED`)
 * o encender/apagar sus preferencias de notificación desde Ajustes.
 */
export class UpdateDevicePreferences {
  constructor(private readonly manageDeviceRepo: ManageDeviceRepo) {}

  async execute(dto: UpdateDevicePreferencesDTO): Promise<boolean> {
    return await this.manageDeviceRepo.updatePreferences(dto);
  }
}
